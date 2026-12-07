import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditStatus, CapaStatus, FindingSource, FindingStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';
import type { AuthenticatedUser } from '../auth/guards/jwt-auth.guard.js';
import { ActingUser, QualityAccessService, parseDate, personSelect } from './quality-access.service.js';
import {
  CloseFindingDto,
  CompleteCapaActionDto,
  CreateCapaActionDto,
  CreateFindingDto,
  OpenCapaDto,
  UpdateCapaDto,
  VerifyCapaDto,
} from './dto/finding.dto.js';

/** Reference prefix for each source: AF-2026-001, NC-…, CC-…, SI-…. */
const REFERENCE_PREFIX: Record<FindingSource, string> = {
  AUDIT: 'AF',
  NONCONFORMANCE: 'NC',
  CUSTOMER_COMPLAINT: 'CC',
  SUPPLIER_ISSUE: 'SI',
};

const capaInclude = {
  owner: { select: personSelect },
  verifier: { select: personSelect },
  openedBy: { select: personSelect },
  actions: { include: { owner: { select: personSelect } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.CapaInclude;

const findingDetailInclude = {
  raisedBy: { select: personSelect },
  audit: { select: { id: true, reference: true, title: true, status: true } },
  checklistItem: { select: { id: true, clause: true, requirement: true } },
  document: { select: { id: true, controlNumber: true, title: true } },
  files: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true } },
  capa: { include: capaInclude },
} satisfies Prisma.FindingInclude;

/**
 * Findings and their CAPA. Anyone in the company can report a nonconformance, complaint,
 * or supplier issue; the audit team raises audit findings. A quality lead opens the CAPA
 * (owner, verifier, due date) or closes a finding that needs no action. The owner records
 * containment, root cause, and actions; each action's owner completes it; the verifier
 * confirms effectiveness, which closes the CAPA and the finding.
 */
@Injectable()
export class FindingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: QualityAccessService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    return this.prisma.finding.findMany({
      where: { tenantId: user.tenantId },
      include: {
        raisedBy: { select: personSelect },
        audit: { select: { id: true, reference: true } },
        capa: {
          select: {
            id: true, reference: true, status: true, dueDate: true,
            owner: { select: personSelect },
            actions: { select: { id: true, completedAt: true, dueDate: true } },
          },
        },
      },
      orderBy: { raisedAt: 'desc' },
    });
  }

  async get(findingId: string, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const finding = await this.prisma.finding.findFirst({ where: { id: findingId, tenantId: user.tenantId }, include: findingDetailInclude });
    if (!finding) throw new NotFoundException('Finding not found');
    return { ...finding, permissions: this.permissions(finding, user) };
  }

  /** Work waiting for the signed-in user: open actions, CAPAs they own, CAPAs to verify, and audits they are on. */
  async myWork(actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const capaRef = { select: { id: true, reference: true, findingId: true, finding: { select: { reference: true, title: true } } } };
    const [actions, owned, toVerify, audits, awaitingDecision] = await Promise.all([
      this.prisma.capaAction.findMany({
        where: { ownerId: user.id, completedAt: null, capa: { tenantId: user.tenantId, status: CapaStatus.OPEN } },
        include: { capa: capaRef },
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.capa.findMany({
        where: { tenantId: user.tenantId, ownerId: user.id, status: CapaStatus.OPEN },
        include: { finding: { select: { reference: true, title: true } } },
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.capa.findMany({
        where: { tenantId: user.tenantId, verifierId: user.id, status: CapaStatus.PENDING_VERIFICATION },
        include: { finding: { select: { reference: true, title: true } } },
        orderBy: { submittedAt: 'asc' },
      }),
      this.prisma.audit.findMany({
        where: {
          tenantId: user.tenantId,
          status: { in: [AuditStatus.PLANNED, AuditStatus.IN_PROGRESS] },
          OR: [{ leadAuditorId: user.id }, { team: { some: { userId: user.id } } }],
        },
        select: { id: true, reference: true, title: true, status: true, plannedStart: true, leadAuditorId: true },
        orderBy: { plannedStart: 'asc' },
      }),
      // Quality leads decide whether each new finding needs a CAPA.
      user.isQualityLead
        ? this.prisma.finding.findMany({
          where: { tenantId: user.tenantId, status: FindingStatus.OPEN },
          select: { id: true, reference: true, title: true, severity: true, raisedAt: true },
          orderBy: { raisedAt: 'asc' },
        })
        : Promise.resolve([]),
    ]);
    return { actions, owned, toVerify, audits, awaitingDecision };
  }

  async create(dto: CreateFindingDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);

    if (dto.source === FindingSource.AUDIT) {
      const audit = await this.prisma.audit.findFirst({
        where: { id: dto.auditId, tenantId: user.tenantId },
        include: { team: true, checklist: { select: { id: true } } },
      });
      if (!audit) throw new NotFoundException('Audit not found');
      if (audit.status !== AuditStatus.IN_PROGRESS) throw new ConflictException('Audit findings can only be raised while the audit is in progress');
      const onTeam = audit.leadAuditorId === user.id || audit.team.some((member) => member.userId === user.id);
      if (!onTeam && !user.isQualityLead) throw new ForbiddenException('Only the audit team can raise findings for this audit');
      if (dto.checklistItemId && !audit.checklist.some((item) => item.id === dto.checklistItemId)) {
        throw new BadRequestException('The checklist question does not belong to this audit');
      }
    } else if (dto.auditId || dto.checklistItemId) {
      throw new BadRequestException('Only audit findings can be linked to an audit');
    }
    if (dto.documentId) {
      const document = await this.prisma.document.findFirst({ where: { id: dto.documentId, tenantId: user.tenantId } });
      if (!document) throw new NotFoundException('Related document not found in this company');
    }

    const finding = await this.prisma.$transaction(async (transaction) => {
      const reference = await this.access.nextReference(transaction, 'finding', user.tenantId, REFERENCE_PREFIX[dto.source]);
      return transaction.finding.create({
        data: {
          tenantId: user.tenantId,
          reference,
          source: dto.source,
          severity: dto.severity,
          title: dto.title,
          description: dto.description,
          evidence: dto.evidence || null,
          externalParty: dto.externalParty || null,
          productOrProcess: dto.productOrProcess || null,
          documentId: dto.documentId || null,
          auditId: dto.source === FindingSource.AUDIT ? dto.auditId : null,
          checklistItemId: dto.checklistItemId || null,
          raisedById: user.id,
        },
      });
    });

    await this.auditLog.record({
      actor, action: 'FINDING_RAISED', entityType: 'Finding', entityId: finding.id,
      details: { reference: finding.reference, source: finding.source, severity: finding.severity },
    });
    return this.get(finding.id, actor);
  }

  /** Closes a finding that needs no corrective action (for example an observation), with a justification. */
  async closeWithoutCapa(findingId: string, dto: CloseFindingDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    this.access.assertQualityLead(user, 'close findings without a CAPA');
    const finding = await this.findFinding(findingId, user);
    if (finding.capa) throw new ConflictException('This finding has a CAPA; it closes when the CAPA is verified as effective');
    if (finding.status === FindingStatus.CLOSED) throw new ConflictException('This finding is already closed');

    await this.prisma.finding.update({
      where: { id: findingId },
      data: { status: FindingStatus.CLOSED, closedAt: new Date(), closureNote: dto.note },
    });
    await this.auditLog.record({ actor, action: 'FINDING_CLOSED_WITHOUT_CAPA', entityType: 'Finding', entityId: findingId, details: { note: dto.note } });
    return this.get(findingId, actor);
  }

  async openCapa(findingId: string, dto: OpenCapaDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    this.access.assertQualityLead(user, 'open CAPAs');
    const finding = await this.findFinding(findingId, user);
    if (finding.capa) throw new ConflictException(`This finding already has ${finding.capa.reference}`);
    if (finding.status === FindingStatus.CLOSED) throw new ConflictException('This finding is closed');
    await this.access.person(dto.ownerId, user.tenantId, 'CAPA owner');
    await this.access.person(dto.verifierId, user.tenantId, 'Verifier');
    const dueDate = parseDate(dto.dueDate, 'Due date');

    const capa = await this.prisma.$transaction(async (transaction) => {
      const reference = await this.access.nextReference(transaction, 'capa', user.tenantId, 'CAPA');
      const created = await transaction.capa.create({
        data: { tenantId: user.tenantId, reference, findingId, ownerId: dto.ownerId, verifierId: dto.verifierId, openedById: user.id, dueDate },
      });
      await transaction.finding.update({ where: { id: findingId }, data: { status: FindingStatus.CAPA_IN_PROGRESS } });
      await this.access.notify(
        transaction, user.tenantId, user.id, [dto.ownerId], 'CAPA',
        `CAPA assigned: ${reference}`,
        `You own ${reference} for ${finding.reference} "${finding.title}", due ${dueDate.toDateString()}. Record containment, root cause, and actions.`,
      );
      return created;
    });

    await this.auditLog.record({ actor, action: 'CAPA_OPENED', entityType: 'Capa', entityId: capa.id, details: { reference: capa.reference, findingId } });
    return this.get(findingId, actor);
  }

  /** Containment, root cause, and due date. CAPA owner or quality lead, while the CAPA is open. */
  async updateCapa(capaId: string, dto: UpdateCapaDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const capa = await this.findOpenCapa(capaId, user);
    this.assertCapaOwnerOrLead(capa, user, 'update this CAPA');
    if (dto.dueDate && !user.isQualityLead) throw new ForbiddenException('Only a quality lead can change the CAPA due date');

    await this.prisma.capa.update({
      where: { id: capaId },
      data: {
        ...(dto.containment !== undefined ? { containment: dto.containment } : {}),
        ...(dto.rootCauseMethod !== undefined ? { rootCauseMethod: dto.rootCauseMethod } : {}),
        ...(dto.rootCause !== undefined ? { rootCause: dto.rootCause } : {}),
        ...(dto.dueDate ? { dueDate: parseDate(dto.dueDate, 'Due date') } : {}),
      },
    });
    await this.auditLog.record({ actor, action: 'CAPA_UPDATED', entityType: 'Capa', entityId: capaId });
    return this.get(capa.findingId, actor);
  }

  async addAction(capaId: string, dto: CreateCapaActionDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const capa = await this.findOpenCapa(capaId, user);
    this.assertCapaOwnerOrLead(capa, user, 'add actions to this CAPA');
    await this.access.person(dto.ownerId, user.tenantId, 'Action owner');
    const dueDate = parseDate(dto.dueDate, 'Action due date');

    const action = await this.prisma.$transaction(async (transaction) => {
      const created = await transaction.capaAction.create({
        data: { capaId, type: dto.type, description: dto.description, ownerId: dto.ownerId, dueDate },
      });
      await this.access.notify(
        transaction, user.tenantId, user.id, [dto.ownerId], 'CAPA',
        `CAPA action assigned: ${capa.reference}`,
        `${dto.description} (due ${dueDate.toDateString()})`,
      );
      return created;
    });
    await this.auditLog.record({ actor, action: 'CAPA_ACTION_ADDED', entityType: 'CapaAction', entityId: action.id, details: { capaId, type: dto.type } });
    return this.get(capa.findingId, actor);
  }

  async completeAction(capaId: string, actionId: string, dto: CompleteCapaActionDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const capa = await this.findOpenCapa(capaId, user);
    const action = capa.actions.find((item) => item.id === actionId);
    if (!action) throw new NotFoundException('Action not found in this CAPA');
    if (action.completedAt) throw new ConflictException('This action is already complete');
    if (action.ownerId !== user.id && capa.ownerId !== user.id && !user.isQualityLead) {
      throw new ForbiddenException('Only the action owner, the CAPA owner, or a quality lead can complete this action');
    }

    await this.prisma.capaAction.update({ where: { id: actionId }, data: { completedAt: new Date(), completionNote: dto.note || null } });
    await this.auditLog.record({ actor, action: 'CAPA_ACTION_COMPLETED', entityType: 'CapaAction', entityId: actionId, details: { capaId } });
    return this.get(capa.findingId, actor);
  }

  /** Sends the CAPA to its verifier once containment, root cause, and at least one corrective action are done. */
  async submitForVerification(capaId: string, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const capa = await this.findOpenCapa(capaId, user);
    this.assertCapaOwnerOrLead(capa, user, 'submit this CAPA');

    const missing = [
      !capa.containment?.trim() && 'containment',
      !capa.rootCause?.trim() && 'root cause',
      !capa.actions.some((item) => item.type === 'CORRECTIVE') && 'at least one corrective action',
    ].filter(Boolean);
    if (missing.length) throw new ConflictException(`Record ${missing.join(', ')} before submitting for verification`);
    const incomplete = capa.actions.filter((item) => !item.completedAt);
    if (incomplete.length) throw new ConflictException(`Complete all actions before submitting (${incomplete.length} still open)`);

    await this.prisma.$transaction(async (transaction) => {
      await transaction.capa.update({ where: { id: capaId }, data: { status: CapaStatus.PENDING_VERIFICATION, submittedAt: new Date() } });
      await this.access.notify(
        transaction, user.tenantId, user.id, [capa.verifierId], 'CAPA',
        `CAPA ready to verify: ${capa.reference}`,
        `All actions on ${capa.reference} are complete. Check that they were effective and close it, or return it.`,
      );
    });
    await this.auditLog.record({ actor, action: 'CAPA_SUBMITTED_FOR_VERIFICATION', entityType: 'Capa', entityId: capaId });
    return this.get(capa.findingId, actor);
  }

  /**
   * The verifier's effectiveness check. Effective closes the CAPA and its finding;
   * not effective returns it to the owner, who adds further actions and resubmits.
   */
  async verify(capaId: string, dto: VerifyCapaDto, actor: AuthenticatedUser) {
    const user = await this.access.actingUser(actor);
    const capa = await this.prisma.capa.findFirst({ where: { id: capaId, tenantId: user.tenantId } });
    if (!capa) throw new NotFoundException('CAPA not found');
    if (capa.verifierId !== user.id) throw new ForbiddenException('Only the assigned verifier can verify this CAPA');
    if (capa.status !== CapaStatus.PENDING_VERIFICATION) throw new ConflictException('This CAPA is not waiting for verification');

    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      if (dto.effective) {
        await transaction.capa.update({
          where: { id: capaId },
          data: { status: CapaStatus.CLOSED, verifiedAt: now, closedAt: now, effectivenessNote: dto.note || null },
        });
        await transaction.finding.update({ where: { id: capa.findingId }, data: { status: FindingStatus.CLOSED, closedAt: now } });
      } else {
        await transaction.capa.update({
          where: { id: capaId },
          data: { status: CapaStatus.OPEN, submittedAt: null, effectivenessNote: dto.note },
        });
      }
      await this.access.notify(
        transaction, user.tenantId, user.id, [capa.ownerId], 'CAPA',
        dto.effective ? `CAPA closed: ${capa.reference}` : `CAPA returned: ${capa.reference}`,
        dto.effective ? 'The actions were verified as effective.' : `The actions were not effective: ${dto.note}`,
      );
    });

    await this.auditLog.record({
      actor, action: dto.effective ? 'CAPA_VERIFIED_EFFECTIVE' : 'CAPA_VERIFIED_NOT_EFFECTIVE',
      entityType: 'Capa', entityId: capaId, details: { note: dto.note },
    });
    return this.get(capa.findingId, actor);
  }

  /** What the signed-in user can do on the finding page; the endpoints enforce the same rules. */
  private permissions(
    finding: { status: FindingStatus; capa: { status: CapaStatus; ownerId: string; verifierId: string; actions: Array<{ id: string; ownerId: string; completedAt: Date | null }> } | null },
    user: ActingUser,
  ) {
    const capa = finding.capa;
    const ownsCapa = Boolean(capa && (capa.ownerId === user.id || user.isQualityLead));
    return {
      openCapa: user.isQualityLead && !capa && finding.status !== FindingStatus.CLOSED,
      closeWithoutCapa: user.isQualityLead && !capa && finding.status !== FindingStatus.CLOSED,
      editCapa: ownsCapa && capa?.status === CapaStatus.OPEN,
      changeDueDate: user.isQualityLead && capa?.status === CapaStatus.OPEN,
      completeActionIds: capa?.status === CapaStatus.OPEN
        ? capa.actions.filter((action) => !action.completedAt && (action.ownerId === user.id || ownsCapa)).map((action) => action.id)
        : [],
      verify: capa?.status === CapaStatus.PENDING_VERIFICATION && capa.verifierId === user.id,
    };
  }

  private async findFinding(findingId: string, user: ActingUser) {
    const finding = await this.prisma.finding.findFirst({ where: { id: findingId, tenantId: user.tenantId }, include: { capa: true } });
    if (!finding) throw new NotFoundException('Finding not found');
    return finding;
  }

  private async findOpenCapa(capaId: string, user: ActingUser) {
    const capa = await this.prisma.capa.findFirst({ where: { id: capaId, tenantId: user.tenantId }, include: { actions: true } });
    if (!capa) throw new NotFoundException('CAPA not found');
    if (capa.status !== CapaStatus.OPEN) {
      throw new ConflictException(capa.status === CapaStatus.CLOSED ? 'This CAPA is closed' : 'This CAPA is waiting for verification and cannot change');
    }
    return capa;
  }

  private assertCapaOwnerOrLead(capa: { ownerId: string }, user: ActingUser, action: string) {
    if (capa.ownerId !== user.id && !user.isQualityLead) {
      throw new ForbiddenException(`Only the CAPA owner or a quality lead can ${action}`);
    }
  }
}
