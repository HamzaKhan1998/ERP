import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CSRF_HEADER,
  SESSION_IDLE_MS,
  SESSION_TOUCH_MS,
  hashSessionToken,
  needsCsrfCheck,
  sameSecret,
  sessionTokenFrom,
} from '../session-cookie.js';

export interface AuthenticatedUser {
  sub: string;
  email: string;
  tenantId: string | null;
  scope: 'TENANT_USER' | 'PLATFORM_ADMIN';
  isTenantAdmin: boolean;
  isPlatformAdmin: boolean;
  /** The Session row behind this request (absent for internal callers such as sign-in auditing). */
  sessionId?: string;
}

export type AuthenticatedRequest = Request & { user: AuthenticatedUser };

const ALLOWED_BEFORE_PASSWORD_CHANGE = 'allowedBeforePasswordChange';

/**
 * Marks a route that still works while the user must change their password (reading their own
 * profile, changing the password, signing out). Every other route answers 403 PASSWORD_CHANGE_REQUIRED.
 */
export const AllowedBeforePasswordChange = () => SetMetadata(ALLOWED_BEFORE_PASSWORD_CHANGE, true);

export const PASSWORD_CHANGE_REQUIRED = 'PASSWORD_CHANGE_REQUIRED';

/**
 * Lets a request through only with a live session cookie: the session exists, has not been
 * revoked, expired, or gone idle, and its account and company are still active. Requests that
 * change data must also carry the session's CSRF token in the X-CSRF-Token header.
 */
@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = sessionTokenFrom(request);
    if (!token) {
      throw new UnauthorizedException('Sign in to continue.');
    }

    const now = new Date();
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      include: {
        user: {
          include: { tenant: { select: { status: true } } },
          omit: { mustChangePassword: false },
        },
      },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= now ||
      now.getTime() - session.lastSeenAt.getTime() > SESSION_IDLE_MS
    ) {
      throw new UnauthorizedException('Your session has ended. Please sign in again.');
    }

    // Re-check the account on every request so that suspending a user or a tenant, or changing
    // a member's admin role, takes effect immediately.
    const { user } = session;
    const scope = session.scope as AuthenticatedUser['scope'];
    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }
    if (scope === 'TENANT_USER' && (!user.tenantId || user.tenant?.status === 'SUSPENDED')) {
      throw new UnauthorizedException('Tenant access is not available');
    }
    if (scope === 'PLATFORM_ADMIN' && !user.isPlatformAdmin) {
      throw new UnauthorizedException('Platform Admin access has been removed');
    }

    // Another website cannot read the CSRF token, so it cannot make a signed-in browser change data.
    if (needsCsrfCheck(request.method) && !sameSecret(session.csrfToken, request.headers[CSRF_HEADER])) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'CSRF_TOKEN_INVALID',
        message: 'This request was refused because it did not come from the app. Reload the page and try again.',
      });
    }

    if (user.mustChangePassword && !this.allowedBeforePasswordChange(context)) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: PASSWORD_CHANGE_REQUIRED,
        message: 'Change your password before continuing.',
      });
    }

    if (now.getTime() - session.lastSeenAt.getTime() > SESSION_TOUCH_MS) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
    }

    request.user = {
      sub: user.id,
      email: user.email,
      tenantId: user.tenantId,
      scope,
      isTenantAdmin: user.isTenantAdmin,
      isPlatformAdmin: user.isPlatformAdmin,
      sessionId: session.id,
    };
    return true;
  }

  private allowedBeforePasswordChange(context: ExecutionContext): boolean {
    return Boolean(
      this.reflector.getAllAndOverride<boolean>(ALLOWED_BEFORE_PASSWORD_CHANGE, [context.getHandler(), context.getClass()]),
    );
  }
}
