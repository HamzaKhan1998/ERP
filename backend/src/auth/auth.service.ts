import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';
import { ChangePasswordDto, PlatformLoginDto, TenantLoginDto } from './dto/login.dto.js';
import { assertAcceptablePassword } from './password-policy.js';
import type { AuthenticatedUser } from './guards/session-auth.guard.js';
import { SESSION_LIFETIME_MS, hashSessionToken, newSecret } from './session-cookie.js';
import { LOCKOUT_MS, LoginThrottleService, MAX_FAILURES_PER_ACCOUNT, tooManyAttempts } from './login-throttle.service.js';

/**
 * Compared against when no account matches, so an unknown email takes as long to reject as a
 * wrong password and response times do not reveal which accounts exist.
 */
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('no-account-has-this-password', 12);

type Scope = 'TENANT_USER' | 'PLATFORM_ADMIN';

/** A new session: the cookie value goes only into the Set-Cookie header, never into the response body. */
export interface IssuedSession {
  sessionToken: string;
  body: { csrfToken: string; user: SessionProfile };
}

/** What the frontend learns about the signed-in user at sign-in (no secrets). */
export interface SessionProfile {
  id: string;
  sub: string;
  email: string;
  name: string;
  designation: string | null;
  tenantId: string | null;
  scope: Scope;
  isTenantAdmin: boolean;
  isPlatformAdmin: boolean;
  mustChangePassword: boolean;
}

/** Where a sign-in attempt came from, for throttling and the audit log. */
export interface LoginContext {
  address: string;
  userAgent?: string;
}

type LoginCandidate = {
  id: string;
  email: string;
  name: string;
  designation: string | null;
  tenantId: string | null;
  isTenantAdmin: boolean;
  isPlatformAdmin: boolean;
  status: string;
  passwordHash: string | null;
  lockedUntil: Date | null;
  mustChangePassword: boolean;
  passwordChangedAt: Date | null;
  tenant?: { status: string } | null;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly throttle: LoginThrottleService,
  ) {}

  async loginTenant(dto: TenantLoginDto, context: LoginContext) {
    this.throttle.assertAllowed(context.address, `${dto.subdomain}/${dto.email}`);
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email, tenant: { subdomain: dto.subdomain } },
      include: { tenant: true },
      // Password hashes are omitted from queries by default (see PrismaService).
      omit: { passwordHash: false, lockedUntil: false, mustChangePassword: false, passwordChangedAt: false },
    });
    const eligible = Boolean(user && user.status === 'ACTIVE' && user.tenant && user.tenant.status !== 'SUSPENDED');
    return this.signIn(user, eligible, dto.password, 'TENANT_USER', `${dto.subdomain}/${dto.email}`, context, 'Invalid tenant credentials');
  }

  async loginPlatform(dto: PlatformLoginDto, context: LoginContext) {
    this.throttle.assertAllowed(context.address, `platform/${dto.email}`);
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email, isPlatformAdmin: true },
      omit: { passwordHash: false, lockedUntil: false, mustChangePassword: false, passwordChangedAt: false },
    });
    const eligible = Boolean(user && user.status === 'ACTIVE');
    return this.signIn(user, eligible, dto.password, 'PLATFORM_ADMIN', `platform/${dto.email}`, context, 'Invalid platform credentials');
  }

  /**
   * Checks a password with the same cost whether or not the account exists, counts wrong
   * passwords (locking the account for 15 minutes after 5 in a row), and records the outcome.
   */
  private async signIn(
    user: LoginCandidate | null,
    eligible: boolean,
    password: string,
    scope: Scope,
    throttleKey: string,
    context: LoginContext,
    failureMessage: string,
  ) {
    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      await this.recordAttempt(user, scope, 'LOGIN_BLOCKED', context);
      throw tooManyAttempts();
    }

    const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !user.passwordHash || !passwordMatches || !eligible) {
      this.throttle.recordFailure(context.address, throttleKey);
      if (user?.passwordHash && !passwordMatches) await this.countWrongPassword(user, scope, context);
      else if (user) await this.recordAttempt(user, scope, 'LOGIN_FAILED', context, { reason: 'account not active' });
      throw new UnauthorizedException(failureMessage);
    }

    this.throttle.recordSuccess(context.address, throttleKey);
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    const session = await this.startSession(user, scope, context);
    await this.recordAttempt(user, scope, 'LOGIN_SUCCEEDED', context);
    return session;
  }

  private async countWrongPassword(user: LoginCandidate, scope: Scope, context: LoginContext) {
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: { increment: 1 } },
      select: { failedLoginCount: true },
    });
    await this.recordAttempt(user, scope, 'LOGIN_FAILED', context, { reason: 'wrong password', consecutiveFailures: updated.failedLoginCount });
    if (updated.failedLoginCount >= MAX_FAILURES_PER_ACCOUNT) {
      const lockedUntil = new Date(Date.now() + LOCKOUT_MS);
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil } });
      await this.recordAttempt(user, scope, 'ACCOUNT_LOCKED', context, { lockedUntil: lockedUntil.toISOString() });
    }
  }

  /** Sign-in events go to the company's audit log so admins can see guessing and lockouts. */
  private recordAttempt(user: LoginCandidate, scope: Scope, action: string, context: LoginContext, details: Record<string, unknown> = {}) {
    return this.auditLog.record({
      actor: {
        sub: user.id,
        email: user.email,
        tenantId: user.tenantId,
        scope,
        isTenantAdmin: user.isTenantAdmin,
        isPlatformAdmin: user.isPlatformAdmin,
      },
      action,
      entityType: 'User',
      entityId: user.id,
      details: { ...details, scope, address: context.address, userAgent: context.userAgent?.slice(0, 200) },
    });
  }

  /** Profile of the signed-in user, read fresh from the database, with the session's CSRF token. */
  async currentUser(actor: AuthenticatedUser) {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.sub },
      include: { tenant: { select: { name: true, subdomain: true } } },
      omit: { mustChangePassword: false },
    });
    if (!user) {
      throw new UnauthorizedException('Account not found');
    }
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      designation: user.designation,
      scope: actor.scope,
      isTenantAdmin: user.isTenantAdmin,
      isPlatformAdmin: user.isPlatformAdmin,
      mustChangePassword: user.mustChangePassword,
      tenant: user.tenant,
      // A page loaded in a new tab gets the token it needs for changes from here.
      csrfToken: actor.sessionId ? (await this.prisma.session.findUnique({ where: { id: actor.sessionId }, select: { csrfToken: true } }))?.csrfToken : undefined,
    };
  }

  /** Signs out this browser: the session stops working at once. */
  async logout(actor: AuthenticatedUser) {
    if (actor.sessionId) {
      await this.prisma.session.updateMany({ where: { id: actor.sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await this.recordSessionEvent(actor, 'LOGGED_OUT');
  }

  /** Signs out every browser where this account is signed in, this one included. */
  async logoutEverywhere(actor: AuthenticatedUser) {
    const ended = await this.prisma.session.updateMany({ where: { userId: actor.sub, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.recordSessionEvent(actor, 'LOGGED_OUT_EVERYWHERE', { sessionsEnded: ended.count });
  }

  private recordSessionEvent(actor: AuthenticatedUser, action: string, details: Record<string, unknown> = {}) {
    return this.auditLog.record({ actor, action, entityType: 'User', entityId: actor.sub, details: { ...details, scope: actor.scope } });
  }

  /**
   * Replaces the signed-in user's password. The current password is required (a wrong one counts
   * towards the same 15-minute lockout as sign-in). Every session of the account is ended, and
   * this browser gets a new one so it stays signed in.
   */
  async changePassword(actor: AuthenticatedUser, dto: ChangePasswordDto, context: LoginContext) {
    const throttleKey = `password-change/${actor.sub}`;
    this.throttle.assertAllowed(context.address, throttleKey);
    const user = await this.prisma.user.findUnique({ where: { id: actor.sub }, omit: { passwordHash: false, lockedUntil: false, mustChangePassword: false, passwordChangedAt: false } });
    if (!user) throw new UnauthorizedException('Account not found');
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.recordAttempt(user, actor.scope, 'PASSWORD_CHANGE_BLOCKED', context);
      throw tooManyAttempts();
    }

    const currentMatches = await bcrypt.compare(dto.currentPassword, user.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user.passwordHash || !currentMatches) {
      this.throttle.recordFailure(context.address, throttleKey);
      if (user.passwordHash) await this.countWrongPassword(user, actor.scope, context);
      throw new BadRequestException('Your current password is not correct.');
    }
    assertAcceptablePassword(dto.newPassword);
    if (await bcrypt.compare(dto.newPassword, user.passwordHash)) {
      throw new BadRequestException('The new password must be different from your current password.');
    }

    this.throttle.recordSuccess(context.address, throttleKey);
    const changedAt = new Date();
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      omit: { mustChangePassword: false, passwordChangedAt: false },
      data: {
        passwordHash: await bcrypt.hash(dto.newPassword, 12),
        mustChangePassword: false,
        passwordChangedAt: changedAt,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    const ended = await this.prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: changedAt } });
    await this.recordAttempt(user, actor.scope, 'PASSWORD_CHANGED', context, { required: user.mustChangePassword, sessionsEnded: ended.count });
    return this.startSession(updated, actor.scope, context);
  }

  /** Creates a session row and returns the cookie value and the response body for the browser. */
  private async startSession(
    user: {
      id: string;
      email: string;
      name: string;
      designation: string | null;
      tenantId: string | null;
      isTenantAdmin: boolean;
      isPlatformAdmin: boolean;
      mustChangePassword: boolean;
    },
    scope: Scope,
    context: LoginContext,
  ): Promise<IssuedSession> {
    const sessionToken = newSecret();
    const csrfToken = newSecret();
    const now = new Date();
    // Housekeeping: drop this account's sessions that ended more than a day ago.
    await this.prisma.session.deleteMany({
      where: { userId: user.id, OR: [{ expiresAt: { lt: new Date(now.getTime() - 86_400_000) } }, { revokedAt: { lt: new Date(now.getTime() - 86_400_000) } }] },
    });
    await this.prisma.session.create({
      data: {
        tokenHash: hashSessionToken(sessionToken),
        csrfToken,
        userId: user.id,
        scope,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
        address: context.address,
        userAgent: context.userAgent?.slice(0, 200),
      },
    });
    return {
      sessionToken,
      body: {
        csrfToken,
        user: {
          id: user.id,
          sub: user.id,
          email: user.email,
          name: user.name,
          designation: user.designation,
          tenantId: user.tenantId,
          scope,
          isTenantAdmin: user.isTenantAdmin,
          isPlatformAdmin: user.isPlatformAdmin,
          mustChangePassword: user.mustChangePassword,
        },
      },
    };
  }
}
