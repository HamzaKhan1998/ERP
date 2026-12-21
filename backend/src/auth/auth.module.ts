import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginThrottleService } from './login-throttle.service.js';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import { TenantAdminGuard } from './guards/tenant-admin.guard.js';
import { PlatformAdminGuard } from './guards/platform-admin.guard.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, LoginThrottleService, SessionAuthGuard, TenantAdminGuard, PlatformAdminGuard],
  exports: [SessionAuthGuard, TenantAdminGuard, PlatformAdminGuard],
})
export class AuthModule {}
