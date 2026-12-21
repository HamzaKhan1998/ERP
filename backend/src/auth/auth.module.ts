import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginThrottleService } from './login-throttle.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { TenantAdminGuard } from './guards/tenant-admin.guard.js';
import { PlatformAdminGuard } from './guards/platform-admin.guard.js';
import { resolveJwtSecret } from './jwt-secret.js';

@Module({
  imports: [
    // Resolved when the app starts, after backend/.env is loaded; throws in production without a strong secret.
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: resolveJwtSecret(),
        signOptions: { expiresIn: '8h' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, LoginThrottleService, JwtAuthGuard, TenantAdminGuard, PlatformAdminGuard],
  exports: [JwtModule, JwtAuthGuard, TenantAdminGuard, PlatformAdminGuard],
})
export class AuthModule {}
