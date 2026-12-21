import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import type { AuthenticatedRequest } from '../auth/guards/session-auth.guard.js';
import {
  CreateFormTemplateDto,
  CreateQualityRecordDto,
  FormVersionDecisionDto,
  SubmitFormVersionDto,
  UpdateFormTemplateDto,
} from './dto/forms.dto.js';
import { FormsService } from './forms.service.js';

@Controller('forms')
@UseGuards(SessionAuthGuard)
export class FormsController {
  constructor(private readonly formsService: FormsService) {}

  @Get('templates')
  listTemplates(@Req() request: AuthenticatedRequest) {
    return this.formsService.listTemplates(request.user);
  }

  @Get('templates/:id')
  getTemplate(@Req() request: AuthenticatedRequest, @Param('id') templateId: string) {
    return this.formsService.getTemplate(templateId, request.user);
  }

  @Post('templates')
  createTemplate(@Req() request: AuthenticatedRequest, @Body() dto: CreateFormTemplateDto) {
    return this.formsService.createTemplate(dto, request.user);
  }

  @Put('templates/:id')
  updateTemplate(@Req() request: AuthenticatedRequest, @Param('id') templateId: string, @Body() dto: UpdateFormTemplateDto) {
    return this.formsService.updateTemplate(templateId, dto, request.user);
  }

  @Post('templates/:id/submit')
  submitForApproval(@Req() request: AuthenticatedRequest, @Param('id') templateId: string, @Body() dto: SubmitFormVersionDto) {
    return this.formsService.submitForApproval(templateId, dto, request.user);
  }

  @Get('approvals')
  listPendingApprovals(@Req() request: AuthenticatedRequest) {
    return this.formsService.listPendingApprovals(request.user);
  }

  @Post('versions/:versionId/decision')
  decideVersion(@Req() request: AuthenticatedRequest, @Param('versionId') versionId: string, @Body() dto: FormVersionDecisionDto) {
    return this.formsService.decideVersion(versionId, dto, request.user);
  }

  @Get('records')
  listRecords(@Req() request: AuthenticatedRequest) {
    return this.formsService.listRecords(request.user);
  }

  @Post('records')
  createRecord(@Req() request: AuthenticatedRequest, @Body() dto: CreateQualityRecordDto) {
    return this.formsService.createRecord(dto, request.user);
  }
}
