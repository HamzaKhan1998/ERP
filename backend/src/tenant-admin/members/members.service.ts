import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditLogService } from '../../audit-log/audit-log.service.js';
import type { AuthenticatedUser } from '../../auth/guards/session-auth.guard.js';
import { CreateMemberDto, MemberResponseDto, UpdateMemberDto } from '../dto/member.dto.js';

/** Role label used by the Tenant Admin UI; it is the only role that grants admin access. */
export const TENANT_ADMIN_ROLE = 'Tenant Admin';

const statusLabels: Record<string, MemberResponseDto['status']> = {
  ACTIVE: 'active',
  INVITED: 'pending',
  SUSPENDED: 'inactive',
};

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async getAllMembers(tenantId: string): Promise<MemberResponseDto[]> {
    const members = await this.prisma.user.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
    });
    return members.map((member) => this.toResponse(member));
  }

  async getMemberById(tenantId: string, memberId: string): Promise<MemberResponseDto | null> {
    const member = await this.prisma.user.findFirst({ where: { id: memberId, tenantId } });
    return member ? this.toResponse(member) : null;
  }

  async createMember(actor: AuthenticatedUser, dto: CreateMemberDto): Promise<MemberResponseDto> {
    const tenantId = actor.tenantId as string;
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing?.tenantId === tenantId) {
      throw new ConflictException('This person is already a member of your company');
    }
    if (existing) {
      // Do not confirm that the address belongs to another company or to a Platform Admin.
      throw new ConflictException('This email address cannot be added. Use a different address or contact support.');
    }

    const member = await this.prisma.user.create({
      data: {
        tenantId,
        email: dto.email,
        name: this.extractNameFromEmail(dto.email),
        designation: dto.designation,
        department: this.normalizeDepartment(dto.department),
        systemRole: dto.role,
        isTenantAdmin: dto.role === TENANT_ADMIN_ROLE,
        status: 'INVITED',
      },
    });

    // Email delivery is not implemented yet; the invitation is recorded in the audit log.
    await this.auditLog.record({
      actor,
      action: 'MEMBER_INVITED',
      entityType: 'User',
      entityId: member.id,
      details: { email: member.email, role: dto.role, designation: dto.designation },
    });
    return this.toResponse(member);
  }

  async updateMember(actor: AuthenticatedUser, memberId: string, dto: UpdateMemberDto): Promise<MemberResponseDto | null> {
    const tenantId = actor.tenantId as string;
    const existing = await this.prisma.user.findFirst({ where: { id: memberId, tenantId } });
    if (!existing) {
      return null;
    }
    if (dto.role && dto.role !== TENANT_ADMIN_ROLE && memberId === actor.sub) {
      throw new ForbiddenException('You cannot remove your own Tenant Admin role');
    }

    const member = await this.prisma.user.update({
      where: { id: memberId },
      data: {
        ...(dto.role ? { systemRole: dto.role, isTenantAdmin: dto.role === TENANT_ADMIN_ROLE } : {}),
        ...(dto.designation ? { designation: dto.designation } : {}),
        ...(dto.department !== undefined ? { department: this.normalizeDepartment(dto.department) } : {}),
      },
    });

    await this.auditLog.record({
      actor,
      action: 'MEMBER_UPDATED',
      entityType: 'User',
      entityId: member.id,
      details: { ...dto },
    });
    return this.toResponse(member);
  }

  async deleteMember(actor: AuthenticatedUser, memberId: string): Promise<boolean> {
    const tenantId = actor.tenantId as string;
    const existing = await this.prisma.user.findFirst({ where: { id: memberId, tenantId } });
    if (!existing) {
      return false;
    }
    if (memberId === actor.sub) {
      throw new ForbiddenException('You cannot remove yourself');
    }

    await this.prisma.user.update({ where: { id: memberId }, data: { status: 'SUSPENDED', isTenantAdmin: false } });
    await this.auditLog.record({
      actor,
      action: 'MEMBER_SUSPENDED',
      entityType: 'User',
      entityId: memberId,
      details: { email: existing.email },
    });
    return true;
  }

  private toResponse(member: {
    id: string;
    email: string;
    name: string;
    systemRole: string;
    isTenantAdmin: boolean;
    designation: string | null;
    department: string | null;
    status: string;
    createdAt: Date;
  }): MemberResponseDto {
    return {
      id: member.id,
      email: member.email,
      name: member.name,
      role: member.isTenantAdmin ? TENANT_ADMIN_ROLE : member.systemRole,
      designation: member.designation ?? 'Staff Member',
      department: member.department ?? undefined,
      status: statusLabels[member.status] ?? 'inactive',
      dateAdded: member.createdAt.toISOString().split('T')[0],
    };
  }

  private normalizeDepartment(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  private extractNameFromEmail(email: string): string {
    const name = email.split('@')[0];
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
}
