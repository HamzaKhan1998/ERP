import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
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

/**
 * `pwd` is when the password was last changed (milliseconds, 0 if never) at the time the token
 * was issued; a token whose value no longer matches the account was issued before a password change.
 */
type SignedClaims = AuthenticatedUser & { pwd?: number };

const ALLOWED_BEFORE_PASSWORD_CHANGE = 'allowedBeforePasswordChange';

/**
 * Marks a route that still works while the user must change their password (reading their own
 * profile and changing the password). Every other route answers 403 PASSWORD_CHANGE_REQUIRED.
 */
export const AllowedBeforePasswordChange = () => SetMetadata(ALLOWED_BEFORE_PASSWORD_CHANGE, true);

export const PASSWORD_CHANGE_REQUIRED = 'PASSWORD_CHANGE_REQUIRED';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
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

    let claims: SignedClaims;
    try {
      claims = this.jwt.verify<SignedClaims>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    // Re-check the account on every request so that suspending a user or a
    // tenant, or changing a member's admin role, takes effect immediately
    // instead of when the token expires.
    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      include: { tenant: { select: { status: true } } },
      omit: { mustChangePassword: false, passwordChangedAt: false },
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
    // Changing a password ends every session that started before it (the change itself
    // hands the user a new token).
    if ((claims.pwd ?? 0) !== (user.passwordChangedAt?.getTime() ?? 0)) {
      throw new UnauthorizedException('Your password was changed. Please sign in again.');
    }
    if (user.mustChangePassword && !this.allowedBeforePasswordChange(context)) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: PASSWORD_CHANGE_REQUIRED,
        message: 'Change your password before continuing.',
      });
    }

    request.user = {
      ...claims,
      isTenantAdmin: user.isTenantAdmin,
      isPlatformAdmin: user.isPlatformAdmin,
    };
    return true;
  }

  private allowedBeforePasswordChange(context: ExecutionContext): boolean {
    return Boolean(
      this.reflector.getAllAndOverride<boolean>(ALLOWED_BEFORE_PASSWORD_CHANGE, [context.getHandler(), context.getClass()]),
    );
  }
}
