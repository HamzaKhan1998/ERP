import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { CompanyUserGuard } from './quality-access.service.js';
import type { AuthenticatedRequest } from '../auth/guards/session-auth.guard.js';
import { AuditsService } from './audits.service.js';
import { AuditPlanDto, CancelAuditDto, IssueAuditReportDto, UpdateChecklistItemDto } from './dto/audit.dto.js';

@Controller('audits')
@UseGuards(SessionAuthGuard, CompanyUserGuard)
export class AuditsController {
  constructor(private readonly audits: AuditsService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.audits.list(request.user);
  }

  @Post()
  create(@Req() request: AuthenticatedRequest, @Body() dto: AuditPlanDto) {
    return this.audits.create(dto, request.user);
  }

  @Get(':id')
  get(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.audits.get(id, request.user);
  }

  @Put(':id')
  update(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AuditPlanDto) {
    return this.audits.update(id, dto, request.user);
  }

  @Post(':id/start')
  start(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.audits.start(id, request.user);
  }

  @Put(':id/checklist/:itemId')
  updateChecklistItem(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateChecklistItemDto,
  ) {
    return this.audits.updateChecklistItem(id, itemId, dto, request.user);
  }

  @Post(':id/report')
  issueReport(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: IssueAuditReportDto) {
    return this.audits.issueReport(id, dto, request.user);
  }

  @Post(':id/close')
  close(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.audits.close(id, request.user);
  }

  @Post(':id/cancel')
  cancel(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelAuditDto) {
    return this.audits.cancel(id, dto, request.user);
  }
}
