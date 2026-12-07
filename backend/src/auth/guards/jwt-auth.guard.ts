import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service.js';

export interface AuthenticatedUser {
  sub: string;
  email: string;
  tenantId: string | null;
  scope: 'TENANT_USER' | 'PLATFORM_ADMIN';
  isTenantAdmin: boolean;
  isPlatformAdmin: boolean;
}

export type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length)
      : undefined;

    if (!token) {
      throw new UnauthorizedException('Bearer token required');
    }

    let claims: AuthenticatedUser;
    try {
      claims = this.jwt.verify<AuthenticatedUser>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    // Re-check the account on every request so that suspending a user or a
    // tenant, or changing a member's admin role, takes effect immediately
    // instead of when the token expires.
    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      include: { tenant: { select: { status: true } } },
    });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }
    if (claims.scope === 'TENANT_USER' && (!user.tenantId || user.tenantId !== claims.tenantId || user.tenant?.status === 'SUSPENDED')) {
      throw new UnauthorizedException('Tenant access is not available');
    }
    if (claims.scope === 'PLATFORM_ADMIN' && !user.isPlatformAdmin) {
      throw new UnauthorizedException('Platform Admin access has been removed');
    }

    request.user = {
      ...claims,
      isTenantAdmin: user.isTenantAdmin,
      isPlatformAdmin: user.isPlatformAdmin,
    };
    return true;
  }
}
