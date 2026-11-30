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
} from './dto/document.dto.js';
import type { AuthenticatedUser } from '../auth/guards/jwt-auth.guard.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async createProcedure(dto: CreateProcedureDto, actor: AuthenticatedUser) {
    const effectiveDate = dto.effectiveDate ? new Date(dto.effectiveDate) : new Date();
    const reviewIntervalYears = dto.reviewIntervalYears ?? 3;
    if (Number.isNaN(effectiveDate.getTime()) || !Number.isInteger(reviewIntervalYears) || reviewIntervalYears < 1 || reviewIntervalYears > 10) {
      throw new BadRequestException('Effective date or review interval is invalid');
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
        versions: { include: { assignments: { include: { user: true } } } },
      },
    });
    await this.auditLog.record({ actor, action: 'DOCUMENT_CREATED', entityType: 'Document', entityId: document.id, details: { controlNumber: dto.controlNumber, level: 'LEVEL_2' } });
    return document;
  }

  async listDocuments(actor: AuthenticatedUser) {
    return this.prisma.document.findMany({
      where: actor.scope === 'PLATFORM_ADMIN' ? {} : { tenantId: actor.tenantId ?? '' },
      include: {
        tenant: true,
        versions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
          include: {
            assignments: { include: { user: true } },
            complianceRefs: true,
            files: true,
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
        tenant: true,
        versions: {
          orderBy: { revisionNumber: 'desc' },
          include: {
            assignments: { include: { user: true } },
            approvals: { include: { user: true }, orderBy: { decidedAt: 'desc' } },
            complianceRefs: true,
            revisionHistory: true,
            files: true,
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

  async submitForReview(documentId: string, actor: AuthenticatedUser) {
    const document = await this.prisma.document.findUnique({ where: { id: documentId } });
    if (!document) {
      throw new NotFoundException('Document not found');
    }
    this.assertTenantAccess(document.tenantId, actor);

    if (document.status !== DocumentStatus.DRAFT && document.status !== DocumentStatus.RETURNED_FOR_CORRECTION) {
      throw new ConflictException('Only draft or returned documents can be submitted');
    }

    const latestVersion = await this.prisma.documentVersion.findFirst({
      where: { documentId },
      orderBy: { revisionNumber: 'desc' },
    });

    if (!latestVersion) {
      throw new ConflictException('Document has no version to submit');
    }

    return this.prisma.$transaction(async (transaction) => {
      await transaction.documentVersion.update({
        where: { id: latestVersion.id },
        data: { status: 'DRAFT' },
      });
      return transaction.document.update({
        where: { id: documentId },
        data: { status: DocumentStatus.PENDING_APPROVAL },
      });
    });
  }

  async getApprovalQueue(actor: AuthenticatedUser) {
    const user = await this.actorUser(actor);

    return this.prisma.workflowAssignment.findMany({
      where: {
        userId: user.id,
        type: WorkflowAssignmentType.APPROVED_BY,
        version: {
          status: 'DRAFT',
          document: {
            status: DocumentStatus.PENDING_APPROVAL,
          },
        },
      },
      include: {
        version: {
          include: {
            document: { include: { tenant: true } },
            assignments: { include: { user: true } },
            complianceRefs: true,
            revisionHistory: true,
          },
        },
      },
      orderBy: { assignedAt: 'asc' },
    });
  }

  async recordDecision(versionId: string, dto: DocumentDecisionDto, actor: AuthenticatedUser) {
    const user = await this.actorUser(actor);
    const assignment = await this.prisma.workflowAssignment.findFirst({
      where: {
        versionId,
        userId: user.id,
        type: WorkflowAssignmentType.APPROVED_BY,
      },
      include: { version: { include: { document: true } } },
    });

    if (!assignment) {
      throw new ForbiddenException('You are not the assigned approver for this version');
    }
    if (assignment.version.status !== 'DRAFT' || assignment.version.document.status !== DocumentStatus.PENDING_APPROVAL) {
      throw new ConflictException('Only a version awaiting approval can receive a decision');
    }
    if (!user.tenantId) {
      throw new ForbiddenException('A tenant approver is required');
    }
    this.assertTenantAccess(user.tenantId, actor);

    const status = dto.decision === 'APPROVED'
      ? DocumentStatus.APPROVED
      : DocumentStatus.RETURNED_FOR_CORRECTION;

    return this.prisma.$transaction(async (transaction) => {
      const decision = await transaction.approvalDecision.create({
        data: {
          versionId,
          userId: user.id,
          decision: dto.decision === 'APPROVED'
            ? ApprovalDecisionType.APPROVED
            : ApprovalDecisionType.RETURNED_FOR_CORRECTION,
          comment: dto.comment,
        },
      });

      await transaction.document.update({
        where: { id: assignment.version.documentId },
        data: { status },
      });

      await transaction.documentVersion.update({
        where: { id: versionId },
        data: { status: dto.decision === 'APPROVED' ? 'APPROVED' : 'DRAFT' },
      });

      await this.auditLog.record({ actor, action: `DOCUMENT_${dto.decision}`, entityType: 'DocumentVersion', entityId: versionId, details: { comment: dto.comment } });
      return decision;
    });
  }

  async publishVersion(versionId: string, actor: AuthenticatedUser) {
    const version = await this.prisma.documentVersion.findUnique({
      where: { id: versionId },
      include: {
        document: true,
        approvals: { where: { decision: ApprovalDecisionType.APPROVED } },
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
        tenant: true,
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
      include: { document: true, sourceVersion: true, requestedBy: true },
    });
    await this.auditLog.record({ actor, action: 'CHANGE_REQUEST_CREATED', entityType: 'ChangeRequest', entityId: changeRequest.id, details: { documentId: document.id } });
    return changeRequest;
  }

  async listChangeRequests(actor: AuthenticatedUser) {
    return this.prisma.changeRequest.findMany({
      where: actor.scope === 'PLATFORM_ADMIN' ? {} : { tenantId: actor.tenantId ?? '' },
      include: { document: true, sourceVersion: true, requestedBy: true, reviewedBy: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getChangeRequest(changeRequestId: string, actor: AuthenticatedUser) {
    const request = await this.prisma.changeRequest.findUnique({
      where: { id: changeRequestId },
      include: { document: true, sourceVersion: true, requestedBy: true, reviewedBy: true },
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
      include: { document: true, requestedBy: true, reviewedBy: true },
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
      include: { document: { include: { tenant: true } }, periodicReviews: { orderBy: { reviewedAt: 'desc' }, take: 1 } },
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
