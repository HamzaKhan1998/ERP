import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';

export const AUDIT_TYPES = ['INTERNAL', 'EXTERNAL', 'SUPPLIER', 'CUSTOMER'] as const;
export const CHECKLIST_RESULTS = ['CONFORMS', 'NONCONFORMITY', 'OBSERVATION', 'NOT_APPLICABLE'] as const;

export class ChecklistItemDto {
  @IsOptional()
  @IsString()
  clause?: string;

  @IsString()
  @IsNotEmpty()
  requirement: string;
}

/** An audit plan: used to plan an audit and to change it while it is still PLANNED. */
export class AuditPlanDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsIn(AUDIT_TYPES)
  type: (typeof AUDIT_TYPES)[number];

  @IsString()
  @IsNotEmpty()
  scope: string;

  @IsOptional()
  @IsString()
  criteria?: string;

  /** The department or process audited, or the supplier or customer organisation. */
  @IsString()
  @IsNotEmpty()
  auditee: string;

  @IsDateString()
  plannedStart: string;

  @IsOptional()
  @IsDateString()
  plannedEnd?: string;

  @IsUUID()
  leadAuditorId: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  teamMemberIds?: string[];

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one checklist question' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ChecklistItemDto)
  checklist: ChecklistItemDto[];
}

export class UpdateChecklistItemDto {
  /** null clears the result. */
  @IsOptional()
  @IsIn([...CHECKLIST_RESULTS, null])
  result?: (typeof CHECKLIST_RESULTS)[number] | null;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class IssueAuditReportDto {
  @IsString()
  @IsNotEmpty({ message: 'Write the audit conclusion before issuing the report' })
  conclusion: string;
}

export class CancelAuditDto {
  @IsString()
  @IsNotEmpty({ message: 'Give a reason for cancelling the audit' })
  reason: string;
}
