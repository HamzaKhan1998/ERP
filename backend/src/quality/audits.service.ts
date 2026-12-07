import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditStatus, FindingStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';
import type { AuthenticatedUser } from '../auth/guards/jwt-auth.guard.js';
import { ActingUser, QualityAccessService, parseDate, personSelect } from './quality-access.service.js';
import { AuditPlanDto, CancelAuditDto, IssueAuditReportDto, UpdateChecklistItemDto } from './dto/audit.dto.js';

const findingSummarySelect = {
  id: true,
  reference: true,
  title: true,
  severity: true,
  status: true,
  checklistItemId: true,
  capa: { select: { id: true, reference: true, status: true, dueDate: true } },
} as const;

const auditDetailInclude = {
  leadAuditor: { select: personSelect },
  createdBy: { select: personSelect },
  team: { include: { user: { select: personSelect } } },
  checklist: { orderBy: { sortOrder: 'asc' } },
  findings: { select: findingSummarySelect, orderBy: { raisedAt: 'asc' } },
} satisfies Prisma.AuditInclude;

/**
 * Audits: PLANNED -> IN_PROGRESS -> REPORTED -> CLOSED, or CANCELLED before the report.
 * Quality leads plan, edit, and cancel audits; the lead auditor (or a quality lead) starts
 * them, issues the report, and closes them; the audit team records checklist results.
 */
@Injectable()
export class AuditsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: QualityAccessService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    return this.prisma.audit.findMany({
      where: { tenantId: user.tenantId },
      include: {
        leadAuditor: { select: personSelect },
        team: { include: { user: { select: personSelect } } },
        _count: { select: { checklist: true } },
        findings: { select: { id: true, status: true, severity: true } },
      },
      orderBy: { plannedStart: 'asc' },
    });
  }

  async get(auditId: string, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const audit = await this.prisma.audit.findFirst({ where: { id: auditId, tenantId: user.tenantId }, include: auditDetailInclude });
    if (!audit) throw new NotFoundException('Audit not found');
    return audit;
  }

  async create(dto: AuditPlanDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    this.access.assertQualityLead(user, 'plan audits');
    const plan = await this.validatePlan(dto, user.tenantId);

    const audit = await this.prisma.$transaction(async (transaction) => {
      const reference = await this.access.nextReference(transaction, 'audit', user.tenantId, 'AUD');
      const created = await transaction.audit.create({
        data: {
          tenantId: user.tenantId,
          reference,
          createdById: user.id,
          ...plan.fields,
          team: { create: plan.teamIds.map((userId) => ({ userId })) },
          checklist: { create: plan.checklist },
        },
      });
      await this.access.notify(
        transaction, user.tenantId, user.id, [plan.fields.leadAuditorId, ...plan.teamIds], 'QUALITY_AUDIT',
        `Audit planned: ${reference}`,
        `You are on the audit team for "${created.title}" (${created.auditee}), planned for ${plan.fields.plannedStart.toDateString()}.`,
      );
      return created;
    });

    await this.auditLog.record({ actor, action: 'AUDIT_PLANNED', entityType: 'Audit', entityId: audit.id, details: { reference: audit.reference } });
    return this.get(audit.id, actor);
  }

  /** Changes the plan, team, or checklist of an audit that has not started. */
  async update(auditId: string, dto: AuditPlanDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    this.access.assertQualityLead(user, 'change audit plans');
    const audit = await this.findAudit(auditId, user);
    if (audit.status !== AuditStatus.PLANNED) {
      throw new ConflictException('Only a planned audit can be changed; it has already started or ended');
    }
    const plan = await this.validatePlan(dto, user.tenantId);

    await this.prisma.$transaction(async (transaction) => {
      await transaction.audit.update({ where: { id: auditId }, data: plan.fields });
      await transaction.auditTeamMember.deleteMany({ where: { auditId } });
      await transaction.auditTeamMember.createMany({ data: plan.teamIds.map((userId) => ({ auditId, userId })) });
      await transaction.auditChecklistItem.deleteMany({ where: { auditId } });
      await transaction.auditChecklistItem.createMany({ data: plan.checklist.map((item) => ({ ...item, auditId })) });
    });

    await this.auditLog.record({ actor, action: 'AUDIT_PLAN_UPDATED', entityType: 'Audit', entityId: auditId });
    return this.get(auditId, actor);
  }

  async start(auditId: string, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const audit = await this.findAudit(auditId, user);
    this.assertLeadOrQualityLead(audit, user, 'start this audit');
    if (audit.status !== AuditStatus.PLANNED) throw new ConflictException('Only a planned audit can be started');

    await this.prisma.audit.update({ where: { id: auditId }, data: { status: AuditStatus.IN_PROGRESS, startedAt: new Date() } });
    await this.auditLog.record({ actor, action: 'AUDIT_STARTED', entityType: 'Audit', entityId: auditId });
    return this.get(auditId, actor);
  }

  /** Records a checklist result or note. Only the audit team (or a quality lead) while the audit is in progress. */
  async updateChecklistItem(auditId: string, itemId: string, dto: UpdateChecklistItemDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const audit = await this.findAudit(auditId, user);
    this.assertOnTeam(audit, user, 'record checklist results');
    if (audit.status !== AuditStatus.IN_PROGRESS) throw new ConflictException('Checklist results can only be recorded while the audit is in progress');
    const item = audit.checklist.find((entry) => entry.id === itemId);
    if (!item) throw new NotFoundException('Checklist item not found in this audit');

    const updated = await this.prisma.auditChecklistItem.update({
      where: { id: itemId },
      data: {
        ...(dto.result !== undefined ? { result: dto.result } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      },
    });
    return updated;
  }

  /**
   * Issues the audit report: every checklist question needs a result, and every
   * nonconformity needs a finding raised against it.
   */
  async issueReport(auditId: string, dto: IssueAuditReportDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const audit = await this.findAudit(auditId, user);
    this.assertLeadOrQualityLead(audit, user, 'issue the audit report');
    if (audit.status !== AuditStatus.IN_PROGRESS) throw new ConflictException('The report can only be issued for an audit in progress');

    const unanswered = audit.checklist.filter((item) => !item.result);
    if (unanswered.length) {
      throw new ConflictException(`Record a result for every checklist question first (${unanswered.length} without a result)`);
    }
    const findingItems = new Set(audit.findings.map((finding) => finding.checklistItemId));
    const unraised = audit.checklist.filter((item) => item.result === 'NONCONFORMITY' && !findingItems.has(item.id));
    if (unraised.length) {
      throw new ConflictException(`Raise a finding for every nonconformity first (${unraised.length} without a finding)`);
    }

    await this.prisma.audit.update({
      where: { id: auditId },
      data: { status: AuditStatus.REPORTED, reportIssuedAt: new Date(), conclusion: dto.conclusion },
    });
    await this.auditLog.record({ actor, action: 'AUDIT_REPORT_ISSUED', entityType: 'Audit', entityId: auditId, details: { findings: audit.findings.length } });
    return this.get(auditId, actor);
  }

  /** Closes a reported audit once all of its findings are closed. */
  async close(auditId: string, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const audit = await this.findAudit(auditId, user);
    this.assertLeadOrQualityLead(audit, user, 'close this audit');
    if (audit.status !== AuditStatus.REPORTED) throw new ConflictException('Only an audit whose report has been issued can be closed');
    const open = audit.findings.filter((finding) => finding.status !== FindingStatus.CLOSED);
    if (open.length) {
      throw new ConflictException(`Close all of the audit's findings first (${open.length} still open: ${open.map((finding) => finding.reference).join(', ')})`);
    }

    await this.prisma.audit.update({ where: { id: auditId }, data: { status: AuditStatus.CLOSED, closedAt: new Date() } });
    await this.auditLog.record({ actor, action: 'AUDIT_CLOSED', entityType: 'Audit', entityId: auditId });
    return this.get(auditId, actor);
  }

  async cancel(auditId: string, dto: CancelAuditDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    this.access.assertQualityLead(user, 'cancel audits');
    const audit = await this.findAudit(auditId, user);
    if (audit.status !== AuditStatus.PLANNED && audit.status !== AuditStatus.IN_PROGRESS) {
      throw new ConflictException('Only a planned or in-progress audit can be cancelled');
    }
    if (audit.findings.length) {
      throw new ConflictException('This audit already has findings; issue its report instead of cancelling it');
    }

    await this.prisma.audit.update({
      where: { id: auditId },
      data: { status: AuditStatus.CANCELLED, cancelledAt: new Date(), cancelReason: dto.reason },
    });
    await this.auditLog.record({ actor, action: 'AUDIT_CANCELLED', entityType: 'Audit', entityId: auditId, details: { reason: dto.reason } });
    return this.get(auditId, actor);
  }

  private async findAudit(auditId: string, user: ActingUser) {
    const audit = await this.prisma.audit.findFirst({
      where: { id: auditId, tenantId: user.tenantId },
      include: {
        team: true,
        checklist: { orderBy: { sortOrder: 'asc' } },
        findings: { select: { id: true, reference: true, status: true, checklistItemId: true } },
      },
    });
    if (!audit) throw new NotFoundException('Audit not found');
    return audit;
  }

  private assertLeadOrQualityLead(audit: { leadAuditorId: string }, user: ActingUser, action: string) {
    if (audit.leadAuditorId !== user.id && !user.isQualityLead) {
      throw new ForbiddenException(`Only the lead auditor or a quality lead can ${action}`);
    }
  }

  private assertOnTeam(audit: { leadAuditorId: string; team: Array<{ userId: string }> }, user: ActingUser, action: string) {
    const onTeam = audit.leadAuditorId === user.id || audit.team.some((member) => member.userId === user.id);
    if (!onTeam && !user.isQualityLead) {
      throw new ForbiddenException(`Only the audit team can ${action}`);
    }
  }

  private async validatePlan(dto: AuditPlanDto, tenantId: string) {
    const plannedStart = parseDate(dto.plannedStart, 'Planned start');
    const plannedEnd = dto.plannedEnd ? parseDate(dto.plannedEnd, 'Planned end') : null;
    if (plannedEnd && plannedEnd < plannedStart) throw new BadRequestException('Planned end must be on or after the planned start');

    await this.access.person(dto.leadAuditorId, tenantId, 'Lead auditor');
    const teamIds = [...new Set(dto.teamMemberIds ?? [])].filter((id) => id !== dto.leadAuditorId);
    for (const id of teamIds) await this.access.person(id, tenantId, 'Audit team member');

    return {
      fields: {
        title: dto.title,
        type: dto.type,
        scope: dto.scope,
        criteria: dto.criteria || null,
        auditee: dto.auditee,
        plannedStart,
        plannedEnd,
        leadAuditorId: dto.leadAuditorId,
      },
      teamIds,
      checklist: dto.checklist.map((item, index) => ({ sortOrder: index, clause: item.clause || null, requirement: item.requirement })),
    };
  }
}
