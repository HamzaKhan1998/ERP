import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { FormFieldType, FormVersionStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';
import {
  CreateFormTemplateDto,
  CreateQualityRecordDto,
  FormFieldDefinitionDto,
  FormTemplateContentDto,
  FormVersionDecisionDto,
  SubmitFormVersionDto,
  UpdateFormTemplateDto,
} from './dto/forms.dto.js';
import type { AuthenticatedUser } from '../auth/guards/session-auth.guard.js';

/** Fields of a person shown alongside a form revision's approval. */
const personSelect = { id: true, name: true, email: true, designation: true } as const;

const templateInclude = {
  document: true,
  versions: {
    orderBy: { revisionNumber: 'desc' },
    include: {
      fields: { orderBy: { sortOrder: 'asc' } },
      approvals: { include: { reviewedBy: { select: personSelect }, submittedBy: { select: personSelect } } },
    },
  },
} satisfies Prisma.FormTemplateInclude;

type TemplateWithVersions = Prisma.FormTemplateGetPayload<{ include: typeof templateInclude }>;
type TemplateVersion = TemplateWithVersions['versions'][number];

/** Where the latest revision of a template stands in its approval. */
export type FormApprovalStatus = 'APPROVED' | 'NOT_SUBMITTED' | 'PENDING_APPROVAL' | 'RETURNED';

function approvalStatus(version: TemplateVersion | undefined): FormApprovalStatus {
  if (!version || version.status !== FormVersionStatus.DRAFT) return 'APPROVED';
  const approval = version.approvals[0];
  if (!approval?.submittedAt) return 'NOT_SUBMITTED';
  if (approval.decision === null) return 'PENDING_APPROVAL';
  return 'RETURNED';
}

@Injectable()
export class FormsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  /**
   * Adds the approved (current) revision, the latest revision, and its approval status.
   * `fields` are the current revision's fields, or the latest draft's until one is approved.
   */
  private mapTemplateForClient(template: TemplateWithVersions) {
    const currentVersion = template.versions.find((version) => version.status === FormVersionStatus.CURRENT) ?? null;
    const latestVersion = template.versions[0] ?? null;
    return {
      ...template,
      currentVersion,
      currentVersionId: currentVersion?.id ?? null,
      latestVersion,
      approvalStatus: approvalStatus(latestVersion ?? undefined),
      fields: (currentVersion ?? latestVersion)?.fields ?? [],
    };
  }

  async listTemplates(actor: AuthenticatedUser) {
    const templates = await this.prisma.formTemplate.findMany({
      where: { tenantId: actor.tenantId ?? '' },
      include: templateInclude,
      orderBy: { createdAt: 'desc' },
    });
    return templates.map((template) => this.mapTemplateForClient(template));
  }

  async getTemplate(templateId: string, actor: AuthenticatedUser) {
    const template = await this.findTemplate(templateId, actor);
    return this.mapTemplateForClient(template);
  }

  async createTemplate(dto: CreateFormTemplateDto, actor: AuthenticatedUser) {
    const tenantId = this.tenantOf(actor, 'Form templates belong to a tenant; sign in as a tenant user');
    this.validateFields(dto.fields);
    await this.assertParentDocument(dto.documentId, tenantId);
    const approver = dto.approverId ? await this.findApprover(dto.approverId, tenantId) : null;

    const created = await this.prisma.formTemplate.create({
      data: {
        tenantId,
        title: dto.title,
        controlNumber: dto.controlNumber,
        description: dto.description,
        documentId: dto.documentId,
        versions: {
          create: {
            revisionNumber: 1,
            status: FormVersionStatus.DRAFT,
            fields: { create: this.fieldRows(dto.fields) },
            approvals: approver
              ? { create: { reviewedById: approver.id, submittedById: actor.sub, submittedAt: new Date() } }
              : undefined,
          },
        },
      },
      include: templateInclude,
    });

    await this.auditLog.record({ actor, action: 'FORM_TEMPLATE_CREATED', entityType: 'FormTemplate', entityId: created.id, details: { controlNumber: dto.controlNumber } });
    if (approver) {
      await this.auditLog.record({ actor, action: 'FORM_REVISION_SUBMITTED', entityType: 'FormVersion', entityId: created.versions[0].id, details: { approverId: approver.id } });
    }
    return this.mapTemplateForClient(created);
  }

  /** Changes a template whose latest revision is still a draft (never submitted, or returned for correction). */
  async updateTemplate(templateId: string, dto: UpdateFormTemplateDto, actor: AuthenticatedUser) {
    const tenantId = this.tenantOf(actor, 'Form templates belong to a tenant; sign in as a tenant user');
    const template = await this.findTemplate(templateId, actor);
    const draft = this.editableDraft(template);
    this.validateFields(dto.fields);
    await this.assertParentDocument(dto.documentId, tenantId);

    if (dto.controlNumber !== template.controlNumber && template.versions.some((version) => version.status !== FormVersionStatus.DRAFT)) {
      throw new ConflictException('The control number of an approved form cannot change');
    }
    // Records completed against this revision (before approvals were required) must keep the fields they were captured with.
    const recordCount = await this.prisma.qualityRecord.count({ where: { formVersionId: draft.id } });
    if (recordCount > 0 && !this.sameFields(draft.fields, dto.fields)) {
      throw new ConflictException('This revision already has completed records, so its fields cannot change');
    }

    await this.prisma.$transaction(async (transaction) => {
      await transaction.formTemplate.update({
        where: { id: templateId },
        data: { title: dto.title, controlNumber: dto.controlNumber, description: dto.description, documentId: dto.documentId ?? null },
      });
      if (recordCount === 0) {
        await transaction.formField.deleteMany({ where: { versionId: draft.id } });
        await transaction.formField.createMany({ data: this.fieldRows(dto.fields).map((field) => ({ ...field, versionId: draft.id })) });
      }
    });

    await this.auditLog.record({ actor, action: 'FORM_TEMPLATE_UPDATED', entityType: 'FormTemplate', entityId: templateId, details: { versionId: draft.id } });
    return this.getTemplate(templateId, actor);
  }

  /** Sends the latest draft revision to an approver. Also used to resubmit after a return. */
  async submitForApproval(templateId: string, dto: SubmitFormVersionDto, actor: AuthenticatedUser) {
    const tenantId = this.tenantOf(actor, 'Form templates belong to a tenant; sign in as a tenant user');
    const template = await this.findTemplate(templateId, actor);
    const draft = this.editableDraft(template);
    const approver = await this.findApprover(dto.approverId, tenantId);

    const submission = { reviewedById: approver.id, submittedById: actor.sub, submittedAt: new Date(), decision: null, comment: null, decidedAt: null };
    await this.prisma.formVersionApproval.upsert({
      where: { versionId: draft.id },
      update: submission,
      create: { ...submission, versionId: draft.id },
    });

    await this.auditLog.record({ actor, action: 'FORM_REVISION_SUBMITTED', entityType: 'FormVersion', entityId: draft.id, details: { approverId: approver.id } });
    return this.getTemplate(templateId, actor);
  }

  /** Form revisions waiting for the signed-in user's approval. */
  async listPendingApprovals(actor: AuthenticatedUser) {
    return this.prisma.formVersionApproval.findMany({
      where: {
        reviewedById: actor.sub,
        decision: null,
        submittedAt: { not: null },
        version: { status: FormVersionStatus.DRAFT, template: { tenantId: actor.tenantId ?? '' } },
      },
      include: {
        submittedBy: { select: personSelect },
        version: {
          include: {
            template: { include: { document: true } },
            fields: { orderBy: { sortOrder: 'asc' } },
          },
        },
      },
      orderBy: { submittedAt: 'asc' },
    });
  }

  /**
   * The assigned approver's decision. Approving makes the revision current (superseding the
   * previous one) so records can be completed against it; returning sends it back for edits.
   */
  async decideVersion(versionId: string, dto: FormVersionDecisionDto, actor: AuthenticatedUser) {
    const approval = await this.prisma.formVersionApproval.findUnique({
      where: { versionId },
      include: { version: { include: { template: true } } },
    });
    if (!approval || approval.version.template.tenantId !== actor.tenantId) {
      throw new NotFoundException('Form revision not found');
    }
    if (approval.reviewedById !== actor.sub) {
      throw new ForbiddenException('You are not the assigned approver for this form revision');
    }
    if (!approval.submittedAt || approval.decision !== null || approval.version.status !== FormVersionStatus.DRAFT) {
      throw new ConflictException('This form revision is not waiting for an approval decision');
    }

    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      await transaction.formVersionApproval.update({
        where: { versionId },
        data: { decision: dto.decision, comment: dto.comment, decidedAt: now },
      });
      if (dto.decision === 'APPROVED') {
        await transaction.formVersion.updateMany({
          where: { templateId: approval.version.templateId, status: FormVersionStatus.CURRENT },
          data: { status: FormVersionStatus.SUPERSEDED },
        });
        const nextReviewDate = new Date(now);
        nextReviewDate.setFullYear(nextReviewDate.getFullYear() + approval.version.reviewIntervalYears);
        await transaction.formVersion.update({
          where: { id: versionId },
          data: { status: FormVersionStatus.CURRENT, effectiveDate: now, nextReviewDate },
        });
      }
    });

    await this.auditLog.record({ actor, action: `FORM_REVISION_${dto.decision}`, entityType: 'FormVersion', entityId: versionId, details: { comment: dto.comment } });
    return this.getTemplate(approval.version.templateId, actor);
  }

  async createRecord(dto: CreateQualityRecordDto, actor: AuthenticatedUser) {
    const tenantId = this.tenantOf(actor, 'Quality records belong to a tenant; sign in as a tenant user');
    const template = await this.getTemplate(dto.templateId, actor);
    const current = template.currentVersion;
    if (!current) {
      throw new ConflictException(`${template.controlNumber} has not been approved yet; records can be completed once a revision is approved`);
    }
    if (dto.documentId) {
      const document = await this.prisma.document.findFirst({ where: { id: dto.documentId, tenantId } });
      if (!document) throw new NotFoundException('Record document not found in this tenant');
    }
    if (dto.versionId) {
      const version = await this.prisma.documentVersion.findFirst({ where: { id: dto.versionId, document: { tenantId } } });
      if (!version || (dto.documentId && version.documentId !== dto.documentId)) throw new NotFoundException('Record version is not valid for this tenant or document');
    }
    const values = dto.values ?? {};
    const missing = current.fields.filter((field) => field.required && (values[field.fieldKey] === undefined || values[field.fieldKey] === ''));
    if (missing.length) throw new BadRequestException(`Required fields missing: ${missing.map((field) => field.label).join(', ')}`);
    const invalidChoice = current.fields.find((field) => {
      const value = values[field.fieldKey];
      if (field.type !== FormFieldType.SELECT || value === undefined || value === '') return false;
      const options = Array.isArray(field.optionsJson) ? field.optionsJson.map(String) : [];
      return typeof value !== 'string' || !options.includes(value);
    });
    if (invalidChoice) throw new BadRequestException(`"${invalidChoice.label}" must be one of the listed options`);

    return this.prisma.qualityRecord.create({
      data: {
        tenantId,
        templateId: template.id,
        formVersionId: current.id,
        documentId: dto.documentId,
        versionId: dto.versionId,
        completedById: actor.sub,
        values: values as Prisma.InputJsonObject,
      },
      include: { template: true, formVersion: true, completedBy: { select: personSelect } },
    });
  }

  async listRecords(actor: AuthenticatedUser) {
    return this.prisma.qualityRecord.findMany({
      where: { tenantId: actor.tenantId ?? '' },
      include: { template: true, formVersion: true, completedBy: { select: personSelect }, document: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async findTemplate(templateId: string, actor: AuthenticatedUser) {
    const template = await this.prisma.formTemplate.findFirst({
      where: { id: templateId, tenantId: actor.tenantId ?? '' },
      include: templateInclude,
    });
    if (!template) throw new NotFoundException('Form template not found');
    return template;
  }

  /** The latest revision, if it is a draft that is not currently waiting for its approver. */
  private editableDraft(template: TemplateWithVersions) {
    const latest = template.versions[0];
    const status = approvalStatus(latest);
    if (!latest || status === 'APPROVED') {
      throw new ConflictException('This form is approved; only a draft revision can be changed or submitted');
    }
    if (status === 'PENDING_APPROVAL') {
      throw new ConflictException('This revision is waiting for its approver; it can be changed once it is approved or returned');
    }
    return latest;
  }

  private tenantOf(actor: AuthenticatedUser, message: string) {
    if (!actor.tenantId) throw new ForbiddenException(message);
    return actor.tenantId;
  }

  private validateFields(fields: FormFieldDefinitionDto[]) {
    if (!fields?.length) throw new BadRequestException('At least one form field is required');
    const keys = fields.map((field) => field.fieldKey);
    const duplicateKey = keys.find((key, index) => keys.indexOf(key) !== index);
    if (duplicateKey) throw new BadRequestException(`Field key "${duplicateKey}" is used more than once`);
  }

  private fieldRows(fields: FormTemplateContentDto['fields']) {
    return fields.map((field, index) => ({
      fieldKey: field.fieldKey,
      label: field.label,
      type: FormFieldType[field.type],
      required: field.required ?? false,
      optionsJson: field.options ?? undefined,
      sortOrder: index,
    }));
  }

  private sameFields(existing: TemplateVersion['fields'], incoming: FormFieldDefinitionDto[]) {
    const normalize = (field: { fieldKey: string; label: string; type: string; required?: boolean; options?: unknown }) =>
      JSON.stringify([field.fieldKey, field.label, field.type, field.required ?? false, field.options ?? null]);
    return existing.length === incoming.length
      && existing.every((field, index) => normalize({ ...field, options: field.optionsJson ?? null }) === normalize(incoming[index]));
  }

  private async assertParentDocument(documentId: string | undefined, tenantId: string) {
    if (!documentId) return;
    const document = await this.prisma.document.findFirst({ where: { id: documentId, tenantId } });
    if (!document) throw new NotFoundException('Parent document not found in this tenant');
  }

  private async findApprover(userId: string, tenantId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!user) throw new BadRequestException('Approver: no such person in this company');
    if (user.status === 'SUSPENDED') throw new BadRequestException(`Approver: ${user.email} is suspended and cannot be assigned`);
    return user;
  }
}
