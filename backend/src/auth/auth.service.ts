import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../audit-log/audit-log.service.js';
import { ChangePasswordDto, PlatformLoginDto, TenantLoginDto } from './dto/login.dto.js';
import { assertAcceptablePassword } from './password-policy.js';
import type { AuthenticatedUser } from './guards/jwt-auth.guard.js';
import { LOCKOUT_MS, LoginThrottleService, MAX_FAILURES_PER_ACCOUNT, tooManyAttempts } from './login-throttle.service.js';

/**
 * Compared against when no account matches, so an unknown email takes as long to reject as a
 * wrong password and response times do not reveal which accounts exist.
 */
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('no-account-has-this-password', 12);

type Scope = 'TENANT_USER' | 'PLATFORM_ADMIN';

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
    private readonly jwt: JwtService,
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
    await this.recordAttempt(user, scope, 'LOGIN_SUCCEEDED', context);
    return this.issueToken(user, scope);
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

  /** Profile of the signed-in user, read fresh from the database (used by the frontend header). */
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
    };
  }

  /**
   * Replaces the signed-in user's password. The current password is required (a wrong one counts
   * towards the same 15-minute lockout as sign-in), other sessions are ended, and a new token is
   * returned so this session continues.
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
    // Tokens carry the time of the last password change, so every token issued before this one stops working.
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
    await this.recordAttempt(user, actor.scope, 'PASSWORD_CHANGED', context, { required: user.mustChangePassword });
    return this.issueToken(updated, actor.scope);
  }

  private issueToken(user: {
    id: string;
    email: string;
    name?: string;
    designation?: string | null;
    tenantId: string | null;
    isTenantAdmin?: boolean;
    isPlatformAdmin?: boolean;
    mustChangePassword?: boolean;
    passwordChangedAt?: Date | null;
  }, scope: string) {
    const payload = {
      sub: user.id,
      email: user.email,
      tenantId: user.tenantId,
      scope,
      isTenantAdmin: user.isTenantAdmin ?? false,
      isPlatformAdmin: user.isPlatformAdmin ?? false,
    };

    return {
      accessToken: this.jwt.sign({ ...payload, pwd: user.passwordChangedAt?.getTime() ?? 0 }),
      // name and designation are not in the token; they let the frontend choose a landing page.
      // mustChangePassword sends the user to the change-password page first.
      user: { ...payload, name: user.name, designation: user.designation ?? null, mustChangePassword: user.mustChangePassword ?? false },
    };
  }
}
