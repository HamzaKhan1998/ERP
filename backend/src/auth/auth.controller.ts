import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';
import { PlatformLoginDto, TenantLoginDto } from './dto/login.dto.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import type { AuthenticatedRequest } from './guards/jwt-auth.guard.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('tenant/login')
  loginTenant(@Body() dto: TenantLoginDto, @Req() request: Request) {
    return this.authService.loginTenant(dto, loginContext(request));
  }

  @Post('platform/login')
  loginPlatform(@Body() dto: PlatformLoginDto, @Req() request: Request) {
    return this.authService.loginPlatform(dto, loginContext(request));
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() request: AuthenticatedRequest) {
    return this.authService.currentUser(request.user);
  }
}

/** The caller's address (see TRUST_PROXY in main.ts) and browser, for throttling and the audit log. */
function loginContext(request: Request) {
  return {
    address: request.ip ?? request.socket?.remoteAddress ?? 'unknown',
    userAgent: request.headers['user-agent'],
  };
}
