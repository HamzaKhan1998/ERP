import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApprovalDecisionType,
  ApprovalStage,
  DocumentLevel,
  DocumentStatus,
  WorkflowAssignmentType,
} from '../../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CreateChangeRequestDto,
  CreateProcedureDto,
  DocumentDecisionDto,
  IncorporateChangeRequestDto,
  PeriodicReviewDto,
  ReviewChangeRequestDto,
  UpdateProcedureDto,
} from './dto/document.dto.js';
import type { AuthenticatedUser } from '../auth/guards/session-auth.guard.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';

/** Statuses in which the Prepared By owner can still change and (re)submit a document. */
/** The fields of a person that document screens show; never whole user rows (audit SEC-14). */
const personSelect = { id: true, name: true, email: true, designation: true } as const;
/** The fields of a company that document screens show. */
const tenantSelect = { id: true, name: true, subdomain: true } as const;
/** File details for lists and pages; the storage location stays on the server. */
const fileSelect = { id: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true } as const;

const EDITABLE_STATUSES: DocumentStatus[] = [DocumentStatus.DRAFT, DocumentStatus.RETURNED_FOR_CORRECTION];

/** The sign-off each pending status is waiting for. */
const PENDING_STAGES = {
  [DocumentStatus.PENDING_REVIEW]: { stage: ApprovalStage.REVIEW, assignment: WorkflowAssignmentType.REVIEWED_BY, role: 'reviewer' },
  [DocumentStatus.PENDING_APPROVAL]: { stage: ApprovalStage.APPROVAL, assignment: WorkflowAssignmentType.APPROVED_BY, role: 'approver' },
} as const;

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async createProcedure(dto: CreateProcedureDto, actor: AuthenticatedUser) {
    const effectiveDate = dto.effectiveDate ? new Date(dto.effectiveDate) : new Date();
    const reviewIntervalYears = this.reviewInterval(dto.reviewIntervalYears);
    if (Number.isNaN(effectiveDate.getTime())) {
      throw new BadRequestException('Effective date is invalid');
    }
    if (actor.scope === 'PLATFORM_ADMIN' && !dto.tenantSlug) {
      throw new BadRequestException('Tenant slug is required for Platform Admin document creation');
    }

    const tenant = await this.prisma.tenant.findFirst({
      where: actor.scope === 'PLATFORM_ADMIN'
        ? { slug: dto.tenantSlug as string }
        : { id: actor.tenantId ?? '' },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    if (actor.scope === 'TENANT_USER' && tenant.id !== actor.tenantId) {
      throw new NotFoundException('Tenant not found');
    }

    const [preparedBy, reviewedBy, approvedBy] = await Promise.all([
      this.findAssignee(dto.preparedByEmail, tenant.id, 'Prepared By'),
      this.findAssignee(dto.reviewedByEmail, tenant.id, 'Reviewed By'),
      this.findAssignee(dto.approvedByEmail, tenant.id, 'Approved By'),
    ]);

    const document = await this.prisma.document.create({
      data: {
        tenantId: tenant.id,
        title: dto.title,
        controlNumber: dto.controlNumber,
        level: DocumentLevel.LEVEL_2,
        status: DocumentStatus.DRAFT,
        createdById: actor.sub,
        versions: {
          create: {
            versionLabel: dto.versionLabel,
            revisionNumber: dto.revisionNumber,
            status: 'DRAFT',
            effectiveDate,
            reviewIntervalYears,
            nextReviewDate: this.addYears(effectiveDate, reviewIntervalYears),
            purpose: dto.purpose,
            scope: dto.scope,
            responsibilities: dto.responsibilities,
            procedureContent: dto.procedureContent,
            recordsDescription: dto.recordsDescription,
            relatedDocuments: dto.relatedDocuments,
            complianceNote: dto.complianceNote,
            complianceRefs: dto.complianceStandard && dto.complianceClause ? {
              create: {
                standard: dto.complianceStandard,
                edition: dto.complianceEdition,
                clause: dto.complianceClause,
              },
            } : undefined,
            revisionHistory: dto.revisionDescription ? {
              create: {
                pageNumber: dto.revisionPageNumber,
                revisionNumber: dto.versionLabel,
                changeDescription: dto.revisionDescription,
              },
            } : undefined,
            assignments: {
              create: [
                { userId: preparedBy.id, type: WorkflowAssignmentType.PREPARED_BY },
                { userId: reviewedBy.id, type: WorkflowAssignmentType.REVIEWED_BY },
                { userId: approvedBy.id, type: WorkflowAssignmentType.APPROVED_BY },
              ],
            },
          },
        },
      },
      include: {
        versions: { include: { assignments: { include: { user: { select: personSelect } } } } },
      },
    });
    await this.auditLog.record({ actor, action: 'DOCUMENT_CREATED', entityType: 'Document', entityId: document.id, details: { controlNumber: dto.controlNumber, level: 'LEVEL_2' } });
    return document;
  }

  async listDocuments(actor: AuthenticatedUser) {
    return this.prisma.document.findMany({
      where: actor.scope === 'PLATFORM_ADMIN' ? {} : { tenantId: actor.tenantId ?? '' },
      include: {
        tenant: { select: tenantSelect },
        versions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
          include: {
            assignments: { include: { user: { select: personSelect } } },
            complianceRefs: true,
            files: { select: fileSelect },
          },
        },
        _count: { select: { versions: true, files: true, changeRequests: true, qualityRecords: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async getDocument(documentId: string, actor: AuthenticatedUser) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        tenant: { select: tenantSelect },
        createdBy: { select: { id: true, name: true, email: true } },
        versions: {
          orderBy: { revisionNumber: 'desc' },
          include: {
            assignments: { include: { user: { select: personSelect } } },
            approvals: { include: { user: { select: personSelect } }, orderBy: { decidedAt: 'desc' } },
            // Same order as editableDraft, so the edit form shows the row it updates.
            complianceRefs: { orderBy: { id: 'asc' } },
            revisionHistory: { orderBy: { createdAt: 'asc' } },
            files: { select: fileSelect },
          },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    this.assertTenantAccess(document.tenantId, actor);

    return document;
  }

  /**
   * Edits a draft or returned procedure: its title and identity, the content of its
   * latest version, and the Prepared By / Reviewed By / Approved By chain.
   */
  async updateProcedure(documentId: string, dto: UpdateProcedureDto, actor: AuthenticatedUser) {
    const { document, version } = await this.editableDraft(documentId, actor);

    const firstIssue = document._count.versions === 1;
    if (dto.controlNumber !== document.controlNumber && !firstIssue) {
      throw new ConflictException('The control number of a published document cannot change in a revision');
    }
    const reviewIntervalYears = this.reviewInterval(dto.reviewIntervalYears ?? version.reviewIntervalYears);
    // A first issue always has an effective date. A revision takes effect when it is
    // published, unless a date is set explicitly.
    const effectiveDate = dto.effectiveDate
      ? new Date(dto.effectiveDate)
      : firstIssue ? version.effectiveDate ?? new Date() : null;
    if (effectiveDate && Number.isNaN(effectiveDate.getTime())) {
      throw new BadRequestException('Effective date is invalid');
    }

    const [preparedBy, reviewedBy, approvedBy] = await Promise.all([
      this.findAssignee(dto.preparedByEmail, document.tenantId, 'Prepared By'),
      this.findAssignee(dto.reviewedByEmail, document.tenantId, 'Reviewed By'),
      this.findAssignee(dto.approvedByEmail, document.tenantId, 'Approved By'),
    ]);
    const firstReference = version.complianceRefs[0];
    const firstHistoryRow = version.revisionHistory[0];

    await this.prisma.$transaction(async (transaction) => {
      await transaction.document.update({
        where: { id: documentId },
        data: { title: dto.title, controlNumber: dto.controlNumber },
      });
      await transaction.documentVersion.update({
        where: { id: version.id },
        data: {
          versionLabel: dto.versionLabel,
          effectiveDate,
          reviewIntervalYears,
          nextReviewDate: effectiveDate ? this.addYears(effectiveDate, reviewIntervalYears) : null,
          purpose: dto.purpose,
          scope: dto.scope,
          responsibilities: dto.responsibilities,
          procedureContent: dto.procedureContent,
          recordsDescription: dto.recordsDescription,
          relatedDocuments: dto.relatedDocuments,
          complianceNote: dto.complianceNote,
        },
      });

      // The form edits one compliance reference and one revision-history row; any
      // further rows (for example, copied into a revision from a change request) are kept.
      if (dto.complianceStandard && dto.complianceClause) {
        const reference = { standard: dto.complianceStandard, edition: dto.complianceEdition || null, clause: dto.complianceClause };
        if (firstReference) {
          await transaction.complianceReference.update({ where: { id: firstReference.id }, data: reference });
        } else {
          await transaction.complianceReference.create({ data: { ...reference, versionId: version.id } });
        }
      } else if (firstReference) {
        await transaction.complianceReference.delete({ where: { id: firstReference.id } });
      }
      if (dto.revisionDescription) {
        const row = { pageNumber: dto.revisionPageNumber || null, revisionNumber: dto.versionLabel, changeDescription: dto.revisionDescription };
        if (firstHistoryRow) {
          await transaction.revisionHistory.update({ where: { id: firstHistoryRow.id }, data: row });
        } else {
          await transaction.revisionHistory.create({ data: { ...row, versionId: version.id } });
        }
      } else if (firstHistoryRow) {
        await transaction.revisionHistory.delete({ where: { id: firstHistoryRow.id } });
      }

      for (const [type, user] of [
        [WorkflowAssignmentType.PREPARED_BY, preparedBy],
        [WorkflowAssignmentType.REVIEWED_BY, reviewedBy],
        [WorkflowAssignmentType.APPROVED_BY, approvedBy],
      ] as const) {
        await transaction.workflowAssignment.upsert({
          where: { versionId_type: { versionId: version.id, type } },
          update: { userId: user.id, completedAt: null },
          create: { versionId: version.id, type, userId: user.id },
        });
      }
    });

    await this.auditLog.record({ actor, action: 'DOCUMENT_UPDATED', entityType: 'Document', entityId: documentId, details: { versionId: version.id } });
    return this.getDocument(documentId, actor);
  }

  /** Sends a draft or returned document to its Reviewed By person; the workflow restarts from review. */
  async submitForReview(documentId: string, actor: AuthenticatedUser) {
    const { version } = await this.editableDraft(documentId, actor);

    const assigned = new Set(version.assignments.map((assignment) => assignment.type));
    const missing = [WorkflowAssignmentType.PREPARED_BY, WorkflowAssignmentType.REVIEWED_BY, WorkflowAssignmentType.APPROVED_BY]
      .filter((type) => !assigned.has(type));
    if (missing.length) {
      throw new ConflictException('Assign Prepared By, Reviewed By, and Approved By before submitting');
    }

    const submitted = await this.prisma.$transaction(async (transaction) => {
      await transaction.workflowAssignment.updateMany({
        where: { versionId: version.id, type: WorkflowAssignmentType.PREPARED_BY },
        data: { completedAt: new Date() },
      });
      await transaction.workflowAssignment.updateMany({
        where: { versionId: version.id, type: { not: WorkflowAssignmentType.PREPARED_BY } },
        data: { completedAt: null },
      });
      return transaction.document.update({
        where: { id: documentId },
        data: { status: DocumentStatus.PENDING_REVIEW },
      });
    });
    await this.auditLog.record({ actor, action: 'DOCUMENT_SUBMITTED', entityType: 'DocumentVersion', entityId: version.id, details: { documentId } });
    return submitted;
  }

  /** Versions waiting for the signed-in user: reviews (Reviewed By) and final approvals (Approved By). */
  async getApprovalQueue(actor: AuthenticatedUser) {
    const user = await this.actorUser(actor);

    return this.prisma.workflowAssignment.findMany({
      where: {
        userId: user.id,
        version: { status: 'DRAFT' },
        OR: [
          { type: WorkflowAssignmentType.REVIEWED_BY, version: { document: { status: DocumentStatus.PENDING_REVIEW } } },
          { type: WorkflowAssignmentType.APPROVED_BY, version: { document: { status: DocumentStatus.PENDING_APPROVAL } } },
        ],
      },
      include: {
        version: {
          include: {
            document: { include: { tenant: { select: tenantSelect } } },
            assignments: { include: { user: { select: personSelect } } },
            approvals: { include: { user: { select: personSelect } }, orderBy: { decidedAt: 'desc' } },
            complianceRefs: true,
            revisionHistory: true,
          },
        },
      },
      orderBy: { assignedAt: 'asc' },
    });
  }

  /**
   * Records the Reviewed By or Approved By decision, whichever the document is waiting
   * for. A review sign-off sends it on to the approver; an approval makes the version
   * ready to publish; a return at either step sends it back to Prepared By.
   */
  async recordDecision(versionId: string, dto: DocumentDecisionDto, actor: AuthenticatedUser) {
    const user = await this.actorUser(actor);
    const version = await this.prisma.documentVersion.findUnique({
      where: { id: versionId },
      include: { document: true, assignments: true },
    });
    if (!version) {
      throw new NotFoundException('Document version not found');
    }
    this.assertTenantAccess(version.document.tenantId, actor);

    const pending = version.document.status === DocumentStatus.PENDING_REVIEW || version.document.status === DocumentStatus.PENDING_APPROVAL
      ? PENDING_STAGES[version.document.status]
      : null;
    if (!pending || version.status !== 'DRAFT') {
      throw new ConflictException('This version is not waiting for a review or approval decision');
    }
    const assignment = version.assignments.find((item) => item.type === pending.assignment);
    if (!assignment || assignment.userId !== user.id) {
      throw new ForbiddenException(`You are not the assigned ${pending.role} for this version`);
    }

    const approved = dto.decision === 'APPROVED';
    const nextStatus = !approved
      ? DocumentStatus.RETURNED_FOR_CORRECTION
      : pending.stage === ApprovalStage.REVIEW ? DocumentStatus.PENDING_APPROVAL : DocumentStatus.APPROVED;

    const decision = await this.prisma.$transaction(async (transaction) => {
      const created = await transaction.approvalDecision.create({
        data: {
          versionId,
          userId: user.id,
          stage: pending.stage,
          decision: approved ? ApprovalDecisionType.APPROVED : ApprovalDecisionType.RETURNED_FOR_CORRECTION,
          comment: dto.comment,
        },
      });
      await transaction.document.update({ where: { id: version.documentId }, data: { status: nextStatus } });
      if (approved) {
        await transaction.workflowAssignment.update({ where: { id: assignment.id }, data: { completedAt: new Date() } });
        if (pending.stage === ApprovalStage.APPROVAL) {
          await transaction.documentVersion.update({ where: { id: versionId }, data: { status: 'APPROVED' } });
        }
      } else {
        // Returned: every step signs off again after the correction is resubmitted.
        await transaction.workflowAssignment.updateMany({ where: { versionId }, data: { completedAt: null } });
      }
      return created;
    });

    const action = pending.stage === ApprovalStage.REVIEW ? `DOCUMENT_REVIEW_${dto.decision}` : `DOCUMENT_${dto.decision}`;
    await this.auditLog.record({ actor, action, entityType: 'DocumentVersion', entityId: versionId, details: { comment: dto.comment } });
    return decision;
  }

  async publishVersion(versionId: string, actor: AuthenticatedUser) {
    const version = await this.prisma.documentVersion.findUnique({
      where: { id: versionId },
      include: {
        document: true,
        approvals: { where: { decision: ApprovalDecisionType.APPROVED, stage: ApprovalStage.APPROVAL } },
      },
    });

    if (!version) {
      throw new NotFoundException('Document version not found');
    }
    this.assertTenantAccess(version.document.tenantId, actor);

    if (!actor.isTenantAdmin && actor.scope !== 'PLATFORM_ADMIN') {
      throw new ForbiddenException('Only a Tenant Admin or Platform Admin can publish a version');
    }
    if (version.status !== 'APPROVED' || version.document.status !== DocumentStatus.APPROVED || version.approvals.length === 0) {
      throw new ConflictException('Only an approved version can be published');
    }

    // Revisions created from a change request have no dates yet; they take effect
    // when published and are scheduled for periodic review from that point.
    const effectiveDate = version.effectiveDate ?? new Date();
    const nextReviewDate = version.nextReviewDate ?? this.addYears(effectiveDate, version.reviewIntervalYears);

    return this.prisma.$transaction(async (transaction) => {
      await transaction.documentVersion.updateMany({
        where: { documentId: version.documentId },
        data: { status: 'SUPERSEDED' },
      });
      await transaction.documentVersion.update({
        where: { id: versionId },
        data: { status: 'CURRENT', effectiveDate, nextReviewDate },
      });
      const published = await transaction.document.update({
        where: { id: version.documentId },
        data: { status: DocumentStatus.PUBLISHED },
        include: { versions: { orderBy: { revisionNumber: 'desc' } } },
      });

      const tenantUsers = await transaction.user.findMany({
        where: { tenantId: version.document.tenantId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (tenantUsers.length) {
        const message = `${version.document.title} (${version.versionLabel}) is now the current approved document. Please review it and complete the assigned training.`;
        await transaction.notification.createMany({
          data: tenantUsers.map((user) => ({
            tenantId: version.document.tenantId,
            userId: user.id,
            documentId: version.documentId,
            versionId,
            type: 'DOCUMENT_RELEASE' as const,
            subject: `Document released: ${version.document.controlNumber}`,
            message,
          })),
        });
        await transaction.trainingTask.createMany({
          data: tenantUsers.map((user) => ({
            tenantId: version.document.tenantId,
            documentId: version.documentId,
            versionId,
            assignedToId: user.id,
            title: `Review and understand ${version.document.controlNumber}`,
            dueDate: this.addDays(new Date(), 30),
          })),
          skipDuplicates: true,
        });
      }

      await this.auditLog.record({ actor, action: 'DOCUMENT_PUBLISHED', entityType: 'DocumentVersion', entityId: versionId, details: { documentId: version.documentId } });
      return published;
    });
  }

  async createChangeRequest(dto: CreateChangeRequestDto, actor: AuthenticatedUser) {
    const document = await this.prisma.document.findUnique({
      where: { id: dto.documentId },
      include: {
        tenant: { select: tenantSelect },
        versions: { orderBy: { revisionNumber: 'desc' }, take: 1 },
      },
    });

    if (!document || !document.versions[0]) {
      throw new NotFoundException('Approved document not found');
    }
    this.assertTenantAccess(document.tenantId, actor);

    if (document.status !== DocumentStatus.APPROVED && document.status !== DocumentStatus.PUBLISHED) {
      throw new ConflictException('Only an approved document can receive a change request');
    }

    const changeRequest = await this.prisma.changeRequest.create({
      data: {
        tenantId: document.tenantId,
        documentId: document.id,
        sourceVersionId: document.versions[0].id,
        requestedById: actor.sub,
        existingRequirement: dto.existingRequirement,
        proposedChange: dto.proposedChange,
        reason: dto.reason,
      },
      include: { document: true, sourceVersion: true, requestedBy: { select: personSelect } },
    });
    await this.auditLog.record({ actor, action: 'CHANGE_REQUEST_CREATED', entityType: 'ChangeRequest', entityId: changeRequest.id, details: { documentId: document.id } });
    return changeRequest;
  }

  async listChangeRequests(actor: AuthenticatedUser) {
    return this.prisma.changeRequest.findMany({
      where: actor.scope === 'PLATFORM_ADMIN' ? {} : { tenantId: actor.tenantId ?? '' },
      include: { document: true, sourceVersion: true, requestedBy: { select: personSelect }, reviewedBy: { select: personSelect } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getChangeRequest(changeRequestId: string, actor: AuthenticatedUser) {
    const request = await this.prisma.changeRequest.findUnique({
      where: { id: changeRequestId },
      include: { document: true, sourceVersion: true, requestedBy: { select: personSelect }, reviewedBy: { select: personSelect } },
    });
    if (!request) {
      throw new NotFoundException('Change request not found');
    }
    this.assertTenantAccess(request.tenantId, actor);
    return request;
  }

  async reviewChangeRequest(
    changeRequestId: string,
    dto: ReviewChangeRequestDto,
    actor: AuthenticatedUser,
  ) {
    const request = await this.prisma.changeRequest.findUnique({
      where: { id: changeRequestId },
    });
    if (!request) {
      throw new NotFoundException('Change request not found');
    }
    this.assertTenantAccess(request.tenantId, actor);

    const reviewer = await this.actorUser(actor);
    const designation = reviewer.designation?.toLowerCase() ?? '';
    if (!designation.includes('general manager') && !designation.includes('management representative')) {
      throw new ForbiddenException('Only a General Manager or Management Representative can review a change request');
    }
    if (request.status !== 'SUBMITTED') {
      throw new ConflictException('This change request has already been reviewed');
    }

    const reviewed = await this.prisma.changeRequest.update({
      where: { id: changeRequestId },
      data: {
        status: dto.decision,
        managementComment: dto.comment,
        reviewedById: reviewer.id,
        reviewedAt: new Date(),
      },
      include: { document: true, requestedBy: { select: personSelect }, reviewedBy: { select: personSelect } },
    });
    await this.auditLog.record({ actor, action: `CHANGE_REQUEST_${dto.decision}`, entityType: 'ChangeRequest', entityId: changeRequestId, details: { comment: dto.comment } });
    return reviewed;
  }

  async incorporateChangeRequest(
    changeRequestId: string,
    dto: IncorporateChangeRequestDto,
    actor: AuthenticatedUser,
  ) {
    const request = await this.prisma.changeRequest.findUnique({
      where: { id: changeRequestId },
      include: {
        document: true,
        sourceVersion: {
          include: {
            assignments: true,
            complianceRefs: true,
          },
        },
      },
    });

    if (!request) {
      throw new NotFoundException('Change request not found');
    }
    this.assertTenantAccess(request.tenantId, actor);

    if (!actor.isTenantAdmin && actor.sub !== request.requestedById && actor.scope !== 'PLATFORM_ADMIN') {
      throw new ForbiddenException('Only the requester or a Tenant Admin can incorporate this change');
    }
    if (request.status !== 'ACCEPTED_FOR_CHANGE') {
      throw new ConflictException('Only an accepted change request can be incorporated');
    }
    if (request.document.status !== DocumentStatus.PUBLISHED && request.document.status !== DocumentStatus.APPROVED) {
      throw new ConflictException(
        request.document.status === DocumentStatus.RETIRED
          ? 'A retired document cannot be revised'
          : 'A revision of this document is already in progress',
      );
    }
    // A newer revision than this request's source means another change has already
    // been incorporated (it may be approved but not yet published).
    const newerRevision = await this.prisma.documentVersion.findFirst({
      where: { documentId: request.documentId, revisionNumber: { gt: request.sourceVersion.revisionNumber } },
      select: { id: true },
    });
    if (newerRevision) {
      throw new ConflictException('A newer revision of this document already exists; raise a new change request against the current version');
    }

    const nextRevision = request.sourceVersion.revisionNumber + 1;
    const versionLabel = dto.versionLabel?.trim() || `Revision ${nextRevision}`;
    const changedProcedure = [
      request.sourceVersion.procedureContent ?? '',
      '',
      `Change Request ${request.id}:`,
      request.proposedChange,
    ].join('\n');

    return this.prisma.$transaction(async (transaction) => {
      const nextVersion = await transaction.documentVersion.create({
        data: {
          documentId: request.documentId,
          versionLabel,
          revisionNumber: nextRevision,
          status: 'DRAFT',
          reviewIntervalYears: request.sourceVersion.reviewIntervalYears,
          purpose: request.sourceVersion.purpose,
          scope: request.sourceVersion.scope,
          responsibilities: request.sourceVersion.responsibilities,
          procedureContent: changedProcedure,
          recordsDescription: request.sourceVersion.recordsDescription,
          relatedDocuments: request.sourceVersion.relatedDocuments,
          complianceNote: request.sourceVersion.complianceNote,
          assignments: {
            create: request.sourceVersion.assignments.map((assignment) => ({
              userId: assignment.userId,
              type: assignment.type,
            })),
          },
          complianceRefs: {
            create: request.sourceVersion.complianceRefs.map((reference) => ({
              standard: reference.standard,
              edition: reference.edition,
              clause: reference.clause,
              description: reference.description,
            })),
          },
          revisionHistory: {
            create: {
              revisionNumber: versionLabel,
              changeDescription: request.proposedChange,
            },
          },
        },
      });

      // The source version stays CURRENT until the new revision is approved and
      // published; publishVersion supersedes it at that point.
      await transaction.document.update({
        where: { id: request.documentId },
        data: { status: DocumentStatus.DRAFT },
      });

      const incorporated = await transaction.changeRequest.update({
        where: { id: changeRequestId },
        data: {
          status: 'INCORPORATED',
          incorporatedVersionId: nextVersion.id,
        },
        include: { document: true, sourceVersion: true, incorporatedVersion: true },
      });
      await this.auditLog.record({ actor, action: 'CHANGE_REQUEST_INCORPORATED', entityType: 'ChangeRequest', entityId: changeRequestId, details: { versionId: nextVersion.id } });
      return incorporated;
    });
  }

  async listDueReviews(actor: AuthenticatedUser) {
    const now = new Date();
    return this.prisma.documentVersion.findMany({
      where: {
        status: 'CURRENT',
        nextReviewDate: { lte: now },
        document: {
          status: { not: DocumentStatus.RETIRED },
          ...(actor.scope === 'PLATFORM_ADMIN' ? {} : { tenantId: actor.tenantId ?? '' }),
        },
      },
      include: { document: { include: { tenant: { select: tenantSelect } } }, periodicReviews: { orderBy: { reviewedAt: 'desc' }, take: 1 } },
      orderBy: { nextReviewDate: 'asc' },
    });
  }

  async recordPeriodicReview(dto: PeriodicReviewDto, actor: AuthenticatedUser) {
    const version = await this.prisma.documentVersion.findUnique({
      where: { id: dto.versionId },
      include: { document: true },
    });
    if (!version || version.status !== 'CURRENT') {
      throw new NotFoundException('Current document version not found');
    }
    this.assertTenantAccess(version.document.tenantId, actor);
    if (version.document.status === DocumentStatus.RETIRED) {
      throw new ConflictException('A retired document is not subject to periodic review');
    }

    const reviewer = await this.actorUser(actor);
    const designation = reviewer.designation?.toLowerCase() ?? '';
    if (!reviewer.isTenantAdmin && !designation.includes('general manager') && !designation.includes('management representative')) {
      throw new ForbiddenException('Only a Tenant Admin, General Manager, or Management Representative can complete a periodic review');
    }

    if (dto.outcome === 'REVISION_REQUIRED') {
      const changeRequest = await this.prisma.$transaction(async (transaction) => {
        const review = await transaction.periodicReview.create({
          data: {
            tenantId: version.document.tenantId,
            versionId: version.id,
            reviewedById: reviewer.id,
            outcome: dto.outcome,
            comments: dto.comments,
            referencesChecked: dto.referencesChecked,
          },
        });
        return transaction.changeRequest.create({
          data: {
            tenantId: version.document.tenantId,
            documentId: version.documentId,
            sourceVersionId: version.id,
            requestedById: reviewer.id,
            existingRequirement: 'Periodic review identified a document update requirement.',
            proposedChange: dto.comments ?? 'Update required after periodic review.',
            reason: 'Periodic review outcome: revision required.',
          },
        }).then((request) => ({ review, request }));
      });
      await this.auditLog.record({ actor, action: 'PERIODIC_REVIEW_REVISION_REQUIRED', entityType: 'DocumentVersion', entityId: version.id, details: { reviewId: changeRequest.review.id, changeRequestId: changeRequest.request.id } });
      await this.auditLog.record({ actor, action: 'CHANGE_REQUEST_CREATED', entityType: 'ChangeRequest', entityId: changeRequest.request.id, details: { documentId: version.documentId, source: 'PERIODIC_REVIEW' } });
      return changeRequest;
    }

    // Only a "remains valid" decision schedules the next review. A return for
    // clarification is not a decision, so the document stays due; a retired
    // document leaves the review cycle entirely.
    let nextReviewDate: Date | null = null;
    if (dto.outcome === 'REMAINS_VALID') {
      nextReviewDate = dto.nextReviewDate
        ? new Date(dto.nextReviewDate)
        : this.addYears(new Date(), version.reviewIntervalYears);
      if (Number.isNaN(nextReviewDate.getTime()) || nextReviewDate <= new Date()) {
        throw new BadRequestException('Next review date must be a valid future date');
      }
    }

    const review = await this.prisma.$transaction(async (transaction) => {
      const created = await transaction.periodicReview.create({
        data: {
          tenantId: version.document.tenantId,
          versionId: version.id,
          reviewedById: reviewer.id,
          outcome: dto.outcome,
          comments: dto.comments,
          referencesChecked: dto.referencesChecked,
          nextReviewDate,
        },
      });
      if (dto.outcome === 'RETIRED') {
        await transaction.document.update({ where: { id: version.documentId }, data: { status: DocumentStatus.RETIRED } });
        await transaction.documentVersion.update({ where: { id: version.id }, data: { nextReviewDate: null } });
      } else if (dto.outcome === 'REMAINS_VALID') {
        await transaction.documentVersion.update({ where: { id: version.id }, data: { nextReviewDate } });
      }
      return created;
    });
    await this.auditLog.record({ actor, action: `PERIODIC_REVIEW_${dto.outcome}`, entityType: 'DocumentVersion', entityId: version.id, details: { reviewId: review.id } });
    return review;
  }

  /** The document and its latest version, if the actor may still edit and submit it. */
  private async editableDraft(documentId: string, actor: AuthenticatedUser) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        _count: { select: { versions: true } },
        versions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
          include: {
            assignments: true,
            complianceRefs: { orderBy: { id: 'asc' } },
            revisionHistory: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });
    if (!document) {
      throw new NotFoundException('Document not found');
    }
    this.assertTenantAccess(document.tenantId, actor);

    const version = document.versions[0];
    if (!EDITABLE_STATUSES.includes(document.status) || !version || version.status !== 'DRAFT') {
      throw new ConflictException('Only a draft or a document returned for correction can be changed or submitted');
    }
    const preparedBy = version.assignments.find((item) => item.type === WorkflowAssignmentType.PREPARED_BY);
    const allowed = actor.scope === 'PLATFORM_ADMIN'
      || actor.isTenantAdmin
      || actor.sub === document.createdById
      || actor.sub === preparedBy?.userId;
    if (!allowed) {
      throw new ForbiddenException('Only the Prepared By person, the document creator, or a Tenant Admin can change or submit this draft');
    }
    return { document, version };
  }

  private reviewInterval(years: number | undefined) {
    const value = years ?? 3;
    if (!Number.isInteger(value) || value < 1 || value > 10) {
      throw new BadRequestException('Review interval must be a whole number of years between 1 and 10');
    }
    return value;
  }

  private addYears(date: Date, years: number) {
    const next = new Date(date);
    next.setFullYear(next.getFullYear() + years);
    return next;
  }

  private addDays(date: Date, days: number) {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  }

  /** The signed-in user's account. Looked up by ID: the JWT guard has already confirmed it exists. */
  private async actorUser(actor: AuthenticatedUser) {
    const user = await this.prisma.user.findUnique({ where: { id: actor.sub } });
    if (!user) {
      throw new UnauthorizedException('Account not found');
    }
    return user;
  }

  /** A user named in the request body for a workflow role; a bad value is a client error (400). */
  private async findAssignee(email: string, tenantId: string, role: string) {
    const user = await this.prisma.user.findFirst({ where: { email, tenantId } });
    if (!user) {
      throw new BadRequestException(`${role}: no user with email ${email} in this tenant`);
    }
    if (user.status === 'SUSPENDED') {
      throw new BadRequestException(`${role}: ${email} is suspended and cannot be assigned`);
    }
    return user;
  }

  private assertTenantAccess(tenantId: string, actor: AuthenticatedUser) {
    if (actor.scope !== 'PLATFORM_ADMIN' && actor.tenantId !== tenantId) {
      throw new NotFoundException('Document not found');
    }
  }
}
