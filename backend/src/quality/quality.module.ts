import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuditsController } from './audits.controller.js';
import { AuditsService } from './audits.service.js';
import { FindingsController } from './findings.controller.js';
import { FindingsService } from './findings.service.js';
import { QualityAccessService } from './quality-access.service.js';

/** Audits, findings (audit, nonconformance, customer complaint, supplier issue), and CAPA. */
@Module({
  imports: [AuthModule],
  controllers: [AuditsController, FindingsController],
  providers: [QualityAccessService, AuditsService, FindingsService],
})
export class QualityModule {}
