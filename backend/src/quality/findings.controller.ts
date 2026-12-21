import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { CompanyUserGuard } from './quality-access.service.js';
import type { AuthenticatedRequest } from '../auth/guards/session-auth.guard.js';
import { FindingsService } from './findings.service.js';
import {
  CloseFindingDto,
  CompleteCapaActionDto,
  CreateCapaActionDto,
  CreateFindingDto,
  OpenCapaDto,
  ReassignCapaDto,
  UpdateCapaDto,
  VerifyCapaDto,
} from './dto/finding.dto.js';

@Controller()
@UseGuards(SessionAuthGuard, CompanyUserGuard)
export class FindingsController {
  constructor(private readonly findings: FindingsService) {}

  @Get('quality/my-work')
  myWork(@Req() request: AuthenticatedRequest) {
    return this.findings.myWork(request.user);
  }

  @Get('findings')
  list(@Req() request: AuthenticatedRequest) {
    return this.findings.list(request.user);
  }

  @Post('findings')
  create(@Req() request: AuthenticatedRequest, @Body() dto: CreateFindingDto) {
    return this.findings.create(dto, request.user);
  }

  @Get('findings/:id')
  get(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.findings.get(id, request.user);
  }

  @Post('findings/:id/close')
  close(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseFindingDto) {
    return this.findings.closeWithoutCapa(id, dto, request.user);
  }

  @Post('findings/:id/capa')
  openCapa(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: OpenCapaDto) {
    return this.findings.openCapa(id, dto, request.user);
  }

  @Put('capas/:id')
  updateCapa(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCapaDto) {
    return this.findings.updateCapa(id, dto, request.user);
  }

  @Put('capas/:id/assignees')
  reassign(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReassignCapaDto) {
    return this.findings.reassign(id, dto, request.user);
  }

  @Post('capas/:id/actions')
  addAction(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCapaActionDto) {
    return this.findings.addAction(id, dto, request.user);
  }

  @Post('capas/:id/actions/:actionId/complete')
  completeAction(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('actionId', ParseUUIDPipe) actionId: string,
    @Body() dto: CompleteCapaActionDto,
  ) {
    return this.findings.completeAction(id, actionId, dto, request.user);
  }

  @Post('capas/:id/submit')
  submit(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.findings.submitForVerification(id, request.user);
  }

  @Post('capas/:id/verify')
  verify(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyCapaDto) {
    return this.findings.verify(id, dto, request.user);
  }
}
