import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import type { AuthenticatedRequest } from '../auth/guards/session-auth.guard.js';
import { AuditLogService } from './audit-log.service.js';

@Controller('audit-logs')
@UseGuards(SessionAuthGuard)
export class AuditLogController {
  constructor(private readonly auditLogService: AuditLogService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.auditLogService.listForActor(request.user);
  }
}
