import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard.js';
import { DirectoryService } from './directory.service.js';

@Controller('directory')
@UseGuards(JwtAuthGuard)
export class DirectoryController {
  constructor(private readonly directoryService: DirectoryService) {}

  @Get('people')
  listPeople(@Req() request: AuthenticatedRequest) {
    return this.directoryService.listPeople(request.user);
  }
}
