import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { FormFieldType, FormVersionStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateFormTemplateDto, CreateQualityRecordDto } from './dto/forms.dto.js';
import type { AuthenticatedUser } from '../auth/guards/jwt-auth.guard.js';

@Injectable()
export class FormsService {
  constructor(private readonly prisma: PrismaService) {}

  private pickActiveVersion(template: {
    versions: Array<{
      id: string;
      revisionNumber: number;
      status: FormVersionStatus;
      fields: Array<{
        id: string;
        fieldKey: string;
        label: string;
        type: FormFieldType;
        required: boolean;
        optionsJson: Prisma.JsonValue;
        sortOrder: number;
      }>;
    }>;
  }) {
    return template.versions.find((version) => version.status === FormVersionStatus.CURRENT)
      ?? template.versions[0]
      ?? null;
  }

  private mapTemplateForClient<T extends {
    versions: Array<{
      id: string;
      revisionNumber: number;
      status: FormVersionStatus;
      fields: Array<{
        id: string;
        fieldKey: string;
        label: string;
        type: FormFieldType;
        required: boolean;
        optionsJson: Prisma.JsonValue;
        sortOrder: number;
      }>;
    }>;
  }>(template: T) {
    const activeVersion = this.pickActiveVersion(template);
    return {
      ...template,
      currentVersion: activeVersion,
      currentVersionId: activeVersion?.id ?? null,
      fields: activeVersion?.fields ?? [],
    };
  }

  async listTemplates(actor: AuthenticatedUser) {
    const templates = await this.prisma.formTemplate.findMany({
      where: { tenantId: actor.tenantId ?? '' },
      include: {
        document: true,
        versions: {
          orderBy: { revisionNumber: 'desc' },
          include: {
            fields: { orderBy: { sortOrder: 'asc' } },
            approvals: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return templates.map((template) => this.mapTemplateForClient(template));
  }

  async getTemplate(templateId: string, actor: AuthenticatedUser) {
    const template = await this.prisma.formTemplate.findFirst({
      where: { id: templateId, tenantId: actor.tenantId ?? '' },
      include: {
        document: true,
        versions: {
          orderBy: { revisionNumber: 'desc' },
          include: {
            fields: { orderBy: { sortOrder: 'asc' } },
            approvals: true,
          },
        },
      },
    });
    if (!template) throw new NotFoundException('Form template not found');
    return this.mapTemplateForClient(template);
  }

  async createTemplate(dto: CreateFormTemplateDto, actor: AuthenticatedUser) {
    if (!actor.tenantId) throw new ForbiddenException('Form templates belong to a tenant; sign in as a tenant user');
    if (!dto.fields?.length) throw new BadRequestException('At least one form field is required');
    const fieldKeys = dto.fields.map((field) => field.fieldKey);
    const duplicateKey = fieldKeys.find((key, index) => fieldKeys.indexOf(key) !== index);
    if (duplicateKey) throw new BadRequestException(`Field key "${duplicateKey}" is used more than once`);
    if (dto.documentId) {
      const document = await this.prisma.document.findFirst({
        where: { id: dto.documentId, tenantId: actor.tenantId },
      });
      if (!document) throw new NotFoundException('Parent document not found in this tenant');
    }

    const created = await this.prisma.formTemplate.create({
      data: {
        tenantId: actor.tenantId,
        title: dto.title,
        controlNumber: dto.controlNumber,
        description: dto.description,
        documentId: dto.documentId,
        versions: {
          create: {
            revisionNumber: 1,
            status: FormVersionStatus.DRAFT,
            fields: {
              create: dto.fields.map((field, index) => ({
                fieldKey: field.fieldKey,
                label: field.label,
                type: FormFieldType[field.type],
                required: field.required ?? false,
                optionsJson: field.options ?? undefined,
                sortOrder: index,
              })),
            },
          },
        },
      },
      include: {
        document: true,
        versions: {
          orderBy: { revisionNumber: 'desc' },
          include: {
            fields: { orderBy: { sortOrder: 'asc' } },
            approvals: true,
          },
        },
      },
    });

    return this.mapTemplateForClient(created);
  }

  async createRecord(dto: CreateQualityRecordDto, actor: AuthenticatedUser) {
    if (!actor.tenantId) throw new ForbiddenException('Quality records belong to a tenant; sign in as a tenant user');
    const template = await this.getTemplate(dto.templateId, actor);
    if (!template.currentVersionId) {
      throw new ConflictException('No form version is available for this template');
    }
    if (dto.documentId) {
      const document = await this.prisma.document.findFirst({ where: { id: dto.documentId, tenantId: actor.tenantId } });
      if (!document) throw new NotFoundException('Record document not found in this tenant');
    }
    if (dto.versionId) {
      const version = await this.prisma.documentVersion.findFirst({ where: { id: dto.versionId, document: { tenantId: actor.tenantId } } });
      if (!version || (dto.documentId && version.documentId !== dto.documentId)) throw new NotFoundException('Record version is not valid for this tenant or document');
    }
    const values = dto.values ?? {};
    const missing = template.fields.filter((field) => field.required && (values[field.fieldKey] === undefined || values[field.fieldKey] === ''));
    if (missing.length) throw new BadRequestException(`Required fields missing: ${missing.map((field) => field.label).join(', ')}`);
    const invalidChoice = template.fields.find((field) => {
      const value = values[field.fieldKey];
      if (field.type !== FormFieldType.SELECT || value === undefined || value === '') return false;
      const options = Array.isArray(field.optionsJson) ? field.optionsJson.map(String) : [];
      return typeof value !== 'string' || !options.includes(value);
    });
    if (invalidChoice) throw new BadRequestException(`"${invalidChoice.label}" must be one of the listed options`);

    return this.prisma.qualityRecord.create({
      data: {
        tenantId: actor.tenantId,
        templateId: template.id,
        formVersionId: template.currentVersionId,
        documentId: dto.documentId,
        versionId: dto.versionId,
        completedById: actor.sub,
        values: values as Prisma.InputJsonObject,
      },
      include: { template: true, formVersion: true, completedBy: true },
    });
  }

  async listRecords(actor: AuthenticatedUser) {
    return this.prisma.qualityRecord.findMany({
      where: { tenantId: actor.tenantId ?? '' },
      include: { template: true, formVersion: true, completedBy: true, document: true },
      orderBy: { createdAt: 'desc' },
    });
  }
}
