import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthenticatedRequest, AuthenticatedUser } from '../auth/guards/session-auth.guard.js';

/** Fields of a person included in audit, finding, and CAPA responses. */
export const personSelect = { id: true, name: true, email: true, designation: true } as const;

/** The designation that, like Tenant Admin, may plan audits and open CAPAs (until role-based permissions exist). */
export const QUALITY_LEAD_DESIGNATION = 'Management Representative';

export type Transaction = Prisma.TransactionClient;

export interface ActingUser {
  id: string;
  tenantId: string;
  name: string;
  isQualityLead: boolean;
}

/** Shared rules for the audit, finding, and CAPA services: tenant scope, quality leads, people, references, notifications. */
@Injectable()
export class QualityAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** The signed-in tenant user, with whether they are a quality lead (Tenant Admin or Management Representative). */
  async actingUser(actor: AuthenticatedUser): Promise<ActingUser> {
    if (actor.scope !== 'TENANT_USER' || !actor.tenantId) throw new ForbiddenException(COMPANY_ONLY);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.sub } });
    return {
      id: user.id,
      tenantId: actor.tenantId,
      name: user.name,
      isQualityLead: user.isTenantAdmin || user.designation === QUALITY_LEAD_DESIGNATION,
    };
  }

  assertQualityLead(user: ActingUser, action: string) {
    if (!user.isQualityLead) {
      throw new ForbiddenException(`Only a Tenant Admin or the ${QUALITY_LEAD_DESIGNATION} can ${action}`);
    }
  }

  /** A person in the same company who can be given work (not suspended). */
  async person(userId: string, tenantId: string, role: string, client: Transaction | PrismaService = this.prisma) {
    const user = await client.user.findFirst({ where: { id: userId, tenantId } });
    if (!user) throw new BadRequestException(`${role}: no such person in this company`);
    if (user.status === 'SUSPENDED') throw new BadRequestException(`${role}: ${user.email} is suspended and cannot be assigned`);
    return user;
  }

  /** The next reference such as AUD-2026-004 for this company and year. */
  async nextReference(transaction: Transaction, model: 'audit' | 'finding' | 'capa', tenantId: string, prefix: string) {
    const stem = `${prefix}-${new Date().getFullYear()}-`;
    // Serialise numbering per company and series so parallel requests never pick the same number.
    await transaction.$queryRawUnsafe('SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext($1))) AS numbering', `${tenantId}:${stem}`);
    const where = { tenantId, reference: { startsWith: stem } };
    const existing = model === 'audit'
      ? await transaction.audit.findMany({ where, select: { reference: true } })
      : model === 'finding'
        ? await transaction.finding.findMany({ where, select: { reference: true } })
        : await transaction.capa.findMany({ where, select: { reference: true } });
    const highest = existing.reduce((max, row) => Math.max(max, Number(row.reference.slice(stem.length)) || 0), 0);
    return `${stem}${String(highest + 1).padStart(3, '0')}`;
  }

  /** In-app notifications to the given people (except the person acting). */
  async notify(
    transaction: Transaction,
    tenantId: string,
    actorId: string,
    userIds: Array<string | null | undefined>,
    type: 'QUALITY_AUDIT' | 'CAPA',
    subject: string,
    message: string,
  ) {
    const recipients = [...new Set(userIds.filter((id): id is string => Boolean(id) && id !== actorId))];
    if (!recipients.length) return;
    await transaction.notification.createMany({
      data: recipients.map((userId) => ({ tenantId, userId, type, subject, message })),
    });
  }
}

const COMPANY_ONLY = 'Audits, findings, and CAPA belong to a company; sign in as one of its users';

/** Rejects Platform Admin (and any non-company) tokens before request validation runs. */
@Injectable()
export class CompanyUserGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (user?.scope !== 'TENANT_USER' || !user.tenantId) throw new ForbiddenException(COMPANY_ONLY);
    return true;
  }
}

/** Takes the row lock for an audit, finding, or CAPA so concurrent changes to it run one at a time. */
export async function lockRow(transaction: Transaction, table: 'Audit' | 'Finding' | 'Capa', id: string) {
  await transaction.$queryRawUnsafe(`SELECT 1 FROM "${table}" WHERE id = $1 FOR UPDATE`, id);
}

/** A required date, at midnight UTC if only a date was sent. */
export function parseDate(value: string, label: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`${label} is not a valid date`);
  return date;
}

/** A due date that is today or later. One day of slack covers users ahead of UTC. */
export function parseDueDate(value: string, label: string) {
  const date = parseDate(value, label);
  const earliest = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  if (date.toISOString().slice(0, 10) < earliest) throw new BadRequestException(`${label} cannot be in the past`);
  return date;
}

/** Trimmed text, or null when nothing but whitespace was sent. */
export function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Trimmed text that must not be empty (validation already rejects blank input). */
export function required(value: string): string {
  return value.trim();
}
