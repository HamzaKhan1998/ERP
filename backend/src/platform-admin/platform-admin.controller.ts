import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import type { AuthenticatedRequest } from '../auth/guards/session-auth.guard.js';
import { PlatformAdminGuard } from '../auth/guards/platform-admin.guard.js';
import { AssignTenantAdminDto, CreateTenantDto, UpdateTenantDto, UpdateTenantStatusDto } from './dto/platform-admin.dto.js';
import { PlatformAdminService } from './platform-admin.service.js';

@Controller('platform-admin/tenants')
@UseGuards(SessionAuthGuard, PlatformAdminGuard)
export class PlatformAdminController {
  constructor(private readonly platformAdminService: PlatformAdminService) {}

  @Get()
  listTenants() { return this.platformAdminService.listTenants(); }

  @Get(':id')
  getTenant(@Param('id') id: string) { return this.platformAdminService.getTenant(id); }

  @Post()
  createTenant(@Body() dto: CreateTenantDto) { return this.platformAdminService.createTenant(dto); }

  @Patch(':id')
  updateTenant(@Param('id') id: string, @Body() dto: UpdateTenantDto) { return this.platformAdminService.updateTenant(id, dto); }

  @Post(':id/admin')
  assignTenantAdmin(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() dto: AssignTenantAdminDto) { return this.platformAdminService.assignTenantAdmin(id, dto, request.user); }

  @Patch(':id/status')
  updateStatus(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateTenantStatusDto) { return this.platformAdminService.updateStatus(id, dto, request.user); }
}
