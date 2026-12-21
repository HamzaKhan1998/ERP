import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditStatus, FindingStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';
import type { AuthenticatedUser } from '../auth/guards/session-auth.guard.js';
import { ActingUser, QualityAccessService, Transaction, clean, lockRow, parseDate, personSelect, required } from './quality-access.service.js';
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

/** Results that say the requirement was not (fully) met; a question with a finding must keep one of these. */
const FINDING_RESULTS = new Set(['NONCONFORMITY', 'OBSERVATION']);

/**
 * Audits: PLANNED -> IN_PROGRESS -> REPORTED -> CLOSED, or CANCELLED before the report.
 * Quality leads plan, edit, and cancel audits; the lead auditor (or a quality lead) starts
 * them, issues the report, and closes them; the audit team records checklist results.
 *
 * Every change runs in a transaction that first locks the audit row, then re-reads and
 * checks its state, so two requests can never both move the same audit.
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
      orderBy: [{ plannedStart: 'asc' }, { reference: 'asc' }],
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
      await this.notifyTeam(transaction, user, [plan.fields.leadAuditorId, ...plan.teamIds], created.reference, created.title, created.auditee, plan.fields.plannedStart);
      return created;
    });

    await this.auditLog.record({ actor, action: 'AUDIT_PLANNED', entityType: 'Audit', entityId: audit.id, details: { reference: audit.reference } });
    return this.get(audit.id, actor);
  }

  /** Changes the plan, team, or checklist of an audit that has not started. People added to it are notified. */
  async update(auditId: string, dto: AuditPlanDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    this.access.assertQualityLead(user, 'change audit plans');
    await this.findAudit(auditId, user); // 404 before validating people
    const plan = await this.validatePlan(dto, user.tenantId);

    await this.prisma.$transaction(async (transaction) => {
      const audit = await this.lockAudit(transaction, auditId, user);
      if (audit.status !== AuditStatus.PLANNED) {
        throw new ConflictException('Only a planned audit can be changed; it has already started or ended');
      }
      const before = new Set([audit.leadAuditorId, ...audit.team.map((member) => member.userId)]);
      await transaction.audit.update({ where: { id: auditId }, data: plan.fields });
      await transaction.auditTeamMember.deleteMany({ where: { auditId } });
      await transaction.auditTeamMember.createMany({ data: plan.teamIds.map((userId) => ({ auditId, userId })) });
      await transaction.auditChecklistItem.deleteMany({ where: { auditId } });
      await transaction.auditChecklistItem.createMany({ data: plan.checklist.map((item) => ({ ...item, auditId })) });
      const added = [plan.fields.leadAuditorId, ...plan.teamIds].filter((id) => !before.has(id));
      await this.notifyTeam(transaction, user, added, audit.reference, plan.fields.title, plan.fields.auditee, plan.fields.plannedStart);
    });

    await this.auditLog.record({ actor, action: 'AUDIT_PLAN_UPDATED', entityType: 'Audit', entityId: auditId });
    return this.get(auditId, actor);
  }

  async start(auditId: string, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    await this.prisma.$transaction(async (transaction) => {
      const audit = await this.lockAudit(transaction, auditId, user);
      this.assertLeadOrQualityLead(audit, user, 'start this audit');
      if (audit.status !== AuditStatus.PLANNED) throw new ConflictException('Only a planned audit can be started');
      await transaction.audit.update({ where: { id: auditId }, data: { status: AuditStatus.IN_PROGRESS, startedAt: new Date() } });
    });
    await this.auditLog.record({ actor, action: 'AUDIT_STARTED', entityType: 'Audit', entityId: auditId });
    return this.get(auditId, actor);
  }

  /**
   * Records a checklist result or note. Only the audit team (or a quality lead) while the audit
   * is in progress. A question with a finding must stay a nonconformity or observation.
   */
  async updateChecklistItem(auditId: string, itemId: string, dto: UpdateChecklistItemDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    return this.prisma.$transaction(async (transaction) => {
      const audit = await this.lockAudit(transaction, auditId, user);
      this.assertOnTeam(audit, user, 'record checklist results');
      const item = audit.checklist.find((entry) => entry.id === itemId);
      if (!item) throw new NotFoundException('Checklist item not found in this audit');
      if (audit.status !== AuditStatus.IN_PROGRESS) throw new ConflictException('Checklist results can only be recorded while the audit is in progress');

      if (dto.result !== undefined && !FINDING_RESULTS.has(dto.result ?? '')) {
        const linked = audit.findings.filter((finding) => finding.checklistItemId === itemId);
        if (linked.length) {
          throw new ConflictException(`This question has ${linked.map((finding) => finding.reference).join(', ')}; it must stay a nonconformity or observation`);
        }
      }

      return transaction.auditChecklistItem.update({
        where: { id: itemId },
        data: {
          ...(dto.result !== undefined ? { result: dto.result } : {}),
          ...(dto.notes !== undefined ? { notes: clean(dto.notes) } : {}),
        },
      });
    });
  }

  /**
   * Issues the audit report: every checklist question needs a result, and every
   * nonconformity needs a finding raised against it.
   */
  async issueReport(auditId: string, dto: IssueAuditReportDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const findings = await this.prisma.$transaction(async (transaction) => {
      const audit = await this.lockAudit(transaction, auditId, user);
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

      await transaction.audit.update({
        where: { id: auditId },
        data: { status: AuditStatus.REPORTED, reportIssuedAt: new Date(), conclusion: required(dto.conclusion) },
      });
      return audit.findings.length;
    });
    await this.auditLog.record({ actor, action: 'AUDIT_REPORT_ISSUED', entityType: 'Audit', entityId: auditId, details: { findings } });
    return this.get(auditId, actor);
  }

  /** Closes a reported audit once all of its findings are closed. */
  async close(auditId: string, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    await this.prisma.$transaction(async (transaction) => {
      const audit = await this.lockAudit(transaction, auditId, user);
      this.assertLeadOrQualityLead(audit, user, 'close this audit');
      if (audit.status !== AuditStatus.REPORTED) throw new ConflictException('Only an audit whose report has been issued can be closed');
      const open = audit.findings.filter((finding) => finding.status !== FindingStatus.CLOSED);
      if (open.length) {
        throw new ConflictException(`Close all of the audit's findings first (${open.length} still open: ${open.map((finding) => finding.reference).join(', ')})`);
      }
      await transaction.audit.update({ where: { id: auditId }, data: { status: AuditStatus.CLOSED, closedAt: new Date() } });
    });
    await this.auditLog.record({ actor, action: 'AUDIT_CLOSED', entityType: 'Audit', entityId: auditId });
    return this.get(auditId, actor);
  }

  async cancel(auditId: string, dto: CancelAuditDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const reason = required(dto.reason);
    await this.prisma.$transaction(async (transaction) => {
      const audit = await this.lockAudit(transaction, auditId, user);
      this.access.assertQualityLead(user, 'cancel audits');
      if (audit.status !== AuditStatus.PLANNED && audit.status !== AuditStatus.IN_PROGRESS) {
        throw new ConflictException('Only a planned or in-progress audit can be cancelled');
      }
      if (audit.findings.length) {
        throw new ConflictException('This audit already has findings; issue its report instead of cancelling it');
      }
      await transaction.audit.update({
        where: { id: auditId },
        data: { status: AuditStatus.CANCELLED, cancelledAt: new Date(), cancelReason: reason },
      });
    });
    await this.auditLog.record({ actor, action: 'AUDIT_CANCELLED', entityType: 'Audit', entityId: auditId, details: { reason } });
    return this.get(auditId, actor);
  }

  private auditForChecks(client: Transaction | PrismaService, auditId: string, tenantId: string) {
    return client.audit.findFirst({
      where: { id: auditId, tenantId },
      include: {
        team: true,
        checklist: { orderBy: { sortOrder: 'asc' } },
        findings: { select: { id: true, reference: true, status: true, checklistItemId: true } },
      },
    });
  }

  private async findAudit(auditId: string, user: ActingUser) {
    const audit = await this.auditForChecks(this.prisma, auditId, user.tenantId);
    if (!audit) throw new NotFoundException('Audit not found');
    return audit;
  }

  /** Locks the audit row for this transaction and returns its current state (404 for other companies). */
  private async lockAudit(transaction: Transaction, auditId: string, user: ActingUser) {
    await lockRow(transaction, 'Audit', auditId);
    const audit = await this.auditForChecks(transaction, auditId, user.tenantId);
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

  private async notifyTeam(transaction: Transaction, user: ActingUser, userIds: string[], reference: string, title: string, auditee: string, plannedStart: Date) {
    await this.access.notify(
      transaction, user.tenantId, user.id, userIds, 'QUALITY_AUDIT',
      `Audit planned: ${reference}`,
      `You are on the audit team for "${title}" (${auditee}), planned for ${plannedStart.toDateString()}.`,
    );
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
        title: required(dto.title),
        type: dto.type,
        scope: required(dto.scope),
        criteria: clean(dto.criteria),
        auditee: required(dto.auditee),
        plannedStart,
        plannedEnd,
        leadAuditorId: dto.leadAuditorId,
      },
      teamIds,
      checklist: dto.checklist.map((item, index) => ({ sortOrder: index, clause: clean(item.clause), requirement: required(item.requirement) })),
    };
  }
}
