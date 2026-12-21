import { Controller, Get, Param, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream } from 'node:fs';
import type { Response } from 'express';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import type { AuthenticatedRequest } from '../auth/guards/session-auth.guard.js';
import { FilesService } from './files.service.js';

// Matches the per-type limit enforced in FilesService; rejects oversized uploads before buffering them.
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

@Controller('files')
@UseGuards(SessionAuthGuard)
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post('documents/:documentId')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  upload(
    @Req() request: AuthenticatedRequest,
    @Param('documentId') documentId: string,
    @UploadedFile() file: Express.Multer.File,
    @Query('versionId') versionId?: string,
  ) {
    return this.filesService.upload(documentId, file, request.user, versionId);
  }

  @Post('records/:recordId')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  uploadForRecord(
    @Req() request: AuthenticatedRequest,
    @Param('recordId') recordId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.filesService.uploadForRecord(recordId, file, request.user);
  }

  @Post('findings/:findingId')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  uploadForFinding(
    @Req() request: AuthenticatedRequest,
    @Param('findingId') findingId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.filesService.uploadForFinding(findingId, file, request.user);
  }

  @Get(':fileId/download')
  async download(
    @Req() request: AuthenticatedRequest,
    @Param('fileId') fileId: string,
    @Res() response: Response,
  ) {
    const { file, path } = await this.filesService.getForDownload(fileId, request.user);
    const stream = createReadStream(path);
    // Without an error listener a failed read would crash the whole process.
    stream.on('error', () => {
      if (!response.headersSent) {
        response.status(500).json({ statusCode: 500, message: 'File could not be read', error: 'Internal Server Error' });
      } else {
        response.destroy();
      }
    });
    stream.once('open', () => {
      response.setHeader('Content-Type', file.mimeType);
      response.setHeader('Content-Disposition', `attachment; filename="${file.originalName.replace(/["\\\r\n]/g, '')}"`);
      // Never let a browser run or sniff stored evidence: treat it as the declared type, in a sandbox.
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
      stream.pipe(response);
    });
  }
}
