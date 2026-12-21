import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { TenantStatus } from '../../generated/prisma/enums.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';
import type { AuthenticatedUser } from '../auth/guards/session-auth.guard.js';
import { TENANT_ADMIN_ROLE } from '../tenant-admin/members/members.service.js';
import { AssignTenantAdminDto, CreateTenantDto, UpdateTenantDto, UpdateTenantStatusDto } from './dto/platform-admin.dto.js';

@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  listTenants() {
    return this.prisma.tenant.findMany({
      include: {
        _count: { select: { users: true } },
        users: {
          where: { isTenantAdmin: true },
          select: { name: true, email: true, status: true },
          take: 1,
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getTenant(id: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: {
        // People in the company as the platform console shows them, not whole user rows.
        users: { select: { id: true, name: true, email: true, designation: true, status: true, isTenantAdmin: true, createdAt: true } },
        _count: { select: { documents: true, users: true } },
      },
    });
    if (!tenant) throw new NotFoundException('Tenant not found');
    return tenant;
  }

  // A duplicate slug or subdomain is reported as 409 by PrismaExceptionFilter.
  createTenant(dto: CreateTenantDto) {
    return this.prisma.tenant.create({ data: dto });
  }

  async updateTenant(id: string, dto: UpdateTenantDto) {
    await this.ensureTenant(id);
    return this.prisma.tenant.update({ where: { id }, data: dto });
  }

  async assignTenantAdmin(id: string, dto: AssignTenantAdminDto, actor: AuthenticatedUser) {
    const tenant = await this.ensureTenant(id);
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing && existing.tenantId && existing.tenantId !== tenant.id) {
      throw new ConflictException('This email belongs to another tenant');
    }
    if (existing?.isPlatformAdmin) {
      throw new ConflictException('A Platform Admin account cannot be a Tenant Admin');
    }

    const name = dto.name?.trim() || existing?.name || this.nameFromEmail(dto.email);
    const admin = await this.prisma.$transaction(async (transaction) => {
      // Assigning a Tenant Admin replaces the tenant's previous Tenant Admin(s).
      await transaction.user.updateMany({
        where: { tenantId: tenant.id, isTenantAdmin: true, email: { not: dto.email } },
        data: { isTenantAdmin: false, systemRole: 'MEMBER' },
      });
      return transaction.user.upsert({
        where: { email: dto.email },
        // Keep an existing account's status: re-assigning an active admin must not lock them out.
        update: { tenantId: tenant.id, name, isTenantAdmin: true, systemRole: TENANT_ADMIN_ROLE },
        create: { email: dto.email, name, tenantId: tenant.id, isTenantAdmin: true, systemRole: TENANT_ADMIN_ROLE, status: 'INVITED' },
      });
    });

    // Email delivery is not implemented yet; the invitation is recorded in the audit log.
    await this.auditLog.record({
      actor,
      tenantId: tenant.id,
      action: 'TENANT_ADMIN_ASSIGNED',
      entityType: 'User',
      entityId: admin.id,
      details: { email: admin.email, status: admin.status },
    });
    return admin;
  }

  async updateStatus(id: string, dto: UpdateTenantStatusDto, actor: AuthenticatedUser) {
    await this.ensureTenant(id);
    const tenant = await this.prisma.tenant.update({ where: { id }, data: { status: TenantStatus[dto.status] } });
    await this.auditLog.record({
      actor,
      tenantId: tenant.id,
      action: 'TENANT_STATUS_CHANGED',
      entityType: 'Tenant',
      entityId: tenant.id,
      details: { status: tenant.status },
    });
    return tenant;
  }

  private async ensureTenant(id: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    return tenant;
  }

  private nameFromEmail(email: string) {
    const name = email.split('@')[0].replace(/[._-]+/g, ' ');
    return name.replace(/\b\w/g, (letter) => letter.toUpperCase());
  }
}
