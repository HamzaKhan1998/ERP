import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService, IssuedSession } from './auth.service.js';
import { ChangePasswordDto, PlatformLoginDto, TenantLoginDto } from './dto/login.dto.js';
import { AllowedBeforePasswordChange, SessionAuthGuard } from './guards/session-auth.guard.js';
import type { AuthenticatedRequest } from './guards/session-auth.guard.js';
import { sessionCookieName, sessionCookieOptions } from './session-cookie.js';

/**
 * Sign-in sets an HttpOnly session cookie and returns the user and a CSRF token; the token for
 * the session itself never appears in a response body.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('tenant/login')
  async loginTenant(@Body() dto: TenantLoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return withCookie(response, await this.authService.loginTenant(dto, loginContext(request)));
  }

  @Post('platform/login')
  async loginPlatform(@Body() dto: PlatformLoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return withCookie(response, await this.authService.loginPlatform(dto, loginContext(request)));
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  @AllowedBeforePasswordChange()
  me(@Req() request: AuthenticatedRequest) {
    return this.authService.currentUser(request.user);
  }

  @Post('change-password')
  @HttpCode(200)
  @UseGuards(SessionAuthGuard)
  @AllowedBeforePasswordChange()
  async changePassword(@Body() dto: ChangePasswordDto, @Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: Response) {
    return withCookie(response, await this.authService.changePassword(request.user, dto, loginContext(request)));
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionAuthGuard)
  @AllowedBeforePasswordChange()
  async logout(@Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: Response) {
    await this.authService.logout(request.user);
    clearCookie(response);
  }

  @Post('logout-all')
  @HttpCode(204)
  @UseGuards(SessionAuthGuard)
  @AllowedBeforePasswordChange()
  async logoutEverywhere(@Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: Response) {
    await this.authService.logoutEverywhere(request.user);
    clearCookie(response);
  }
}

function withCookie(response: Response, session: IssuedSession) {
  response.cookie(sessionCookieName(), session.sessionToken, sessionCookieOptions());
  // Sign-in responses are personal; no cache may keep them.
  response.setHeader('Cache-Control', 'no-store');
  return session.body;
}

function clearCookie(response: Response) {
  const { maxAge: _maxAge, ...options } = sessionCookieOptions();
  void _maxAge;
  response.clearCookie(sessionCookieName(), options);
}

/** The caller's address (see TRUST_PROXY in main.ts) and browser, for throttling and the audit log. */
function loginContext(request: Request) {
  return {
    address: request.ip ?? request.socket?.remoteAddress ?? 'unknown',
    userAgent: request.headers['user-agent'],
  };
}
