import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthenticatedUser } from '../auth/guards/session-auth.guard.js';

@Injectable()
export class DirectoryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * People in the signed-in user's tenant who can be assigned to work (everyone
   * except suspended accounts). Read-only and limited to the fields pickers need,
   * so any tenant user can call it, unlike the Tenant Admin member list.
   */
  async listPeople(actor: AuthenticatedUser) {
    if (actor.scope !== 'TENANT_USER' || !actor.tenantId) {
      throw new ForbiddenException('The people directory is available to tenant users');
    }
    return this.prisma.user.findMany({
      where: { tenantId: actor.tenantId, status: { not: 'SUSPENDED' } },
      select: { id: true, name: true, email: true, designation: true, department: true, status: true },
      orderBy: { name: 'asc' },
    });
  }
}
