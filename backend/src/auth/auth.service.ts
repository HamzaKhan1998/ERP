import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { PlatformLoginDto, TenantLoginDto } from './dto/login.dto.js';
import type { AuthenticatedUser } from './guards/jwt-auth.guard.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async loginTenant(dto: TenantLoginDto) {
    const user = await this.prisma.user.findFirst({
      where: {
        email: dto.email,
        tenant: { subdomain: dto.subdomain },
      },
      include: { tenant: true },
      // Password hashes are omitted from queries by default (see PrismaService).
      omit: { passwordHash: false },
    });

    if (!user || !user.passwordHash || user.status !== 'ACTIVE' || !user.tenant || user.tenant.status === 'SUSPENDED') {
      throw new UnauthorizedException('Invalid tenant credentials');
    }

    const validPassword = await bcrypt.compare(dto.password, user.passwordHash);
    if (!validPassword) {
      throw new UnauthorizedException('Invalid tenant credentials');
    }

    return this.issueToken(user, 'TENANT_USER');
  }

  async loginPlatform(dto: PlatformLoginDto) {
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email, isPlatformAdmin: true },
      omit: { passwordHash: false },
    });

    if (!user || !user.passwordHash || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Invalid platform credentials');
    }

    const validPassword = await bcrypt.compare(dto.password, user.passwordHash);
    if (!validPassword) {
      throw new UnauthorizedException('Invalid platform credentials');
    }

    return this.issueToken(user, 'PLATFORM_ADMIN');
  }

  /** Profile of the signed-in user, read fresh from the database (used by the frontend header). */
  async currentUser(actor: AuthenticatedUser) {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.sub },
      include: { tenant: { select: { name: true, subdomain: true } } },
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
      tenant: user.tenant,
    };
  }

  private issueToken(user: {
    id: string;
    email: string;
    name?: string;
    designation?: string | null;
    tenantId: string | null;
    isTenantAdmin?: boolean;
    isPlatformAdmin?: boolean;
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
      accessToken: this.jwt.sign(payload),
      // name and designation are not in the token; they let the frontend choose a landing page.
      user: { ...payload, name: user.name, designation: user.designation ?? null },
    };
  }
}
