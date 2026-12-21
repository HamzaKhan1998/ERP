import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Columns Prisma never returns unless a query asks for them with
 * `omit: { column: false }`. Password hashes and sign-in state must not reach API
 * responses, which often include related users (assignments, approvals, requesters),
 * and the storage location of uploaded files stays on the server.
 */
const globalOmit = {
  user: { passwordHash: true, failedLoginCount: true, lockedUntil: true, mustChangePassword: true, passwordChangedAt: true },
  fileAsset: { storageKey: true },
} as const;

type ClientOptions = { adapter: PrismaPg; omit: typeof globalOmit };

@Injectable()
export class PrismaService extends PrismaClient<ClientOptions> implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
      omit: globalOmit,
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async healthCheck(): Promise<{ status: string; database: string; connected: boolean }> {
    try {
      const result = await this.$queryRaw<{ current_database: string }[]>`
        SELECT current_database() as "current_database"
      `;

      return {
        status: 'ok',
        database: result[0]?.current_database ?? 'unknown',
        connected: true,
      };
    } catch {
      return {
        status: 'error',
        database: 'unknown',
        connected: false,
      };
    }
  }
}
