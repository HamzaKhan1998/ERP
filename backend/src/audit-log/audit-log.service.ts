import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthenticatedUser } from '../auth/guards/session-auth.guard.js';

@Injectable()
export class AuditLogService {
  constructor(private readonly prisma: PrismaService) {}

  record(data: {
    actor: AuthenticatedUser;
    action: string;
    entityType: string;
    entityId?: string;
    details?: Record<string, unknown>;
    /** Tenant the action belongs to, when it differs from the actor's (e.g. Platform Admin actions). */
    tenantId?: string | null;
  }) {
    return this.prisma.auditLog.create({
      data: {
        tenantId: data.tenantId !== undefined ? data.tenantId : data.actor.tenantId,
        actorId: data.actor.sub,
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId,
        details: data.details as Prisma.InputJsonObject | undefined,
      },
    });
  }

  /**
   * The audit log records every user's actions, so only Platform Admins, Tenant Admins, and the
   * Management Representative may read it (security audit SEC-09).
   */
  async listForActor(actor: AuthenticatedUser) {
    if (actor.scope !== 'PLATFORM_ADMIN' && !actor.isTenantAdmin) {
      const user = await this.prisma.user.findUnique({ where: { id: actor.sub }, select: { designation: true } });
      if (user?.designation !== 'Management Representative') {
        throw new ForbiddenException('Only a Tenant Admin or the Management Representative can view the audit log');
      }
    }
    return this.prisma.auditLog.findMany({
      where: actor.scope === 'PLATFORM_ADMIN' ? {} : { tenantId: actor.tenantId ?? '' },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }
}
