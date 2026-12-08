import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, IsUUID, ValidateNested } from 'class-validator';
import { CalendarDate, LONG_TEXT, NotBlank, SHORT_TEXT, Text } from './rules.js';

export const AUDIT_TYPES = ['INTERNAL', 'EXTERNAL', 'SUPPLIER', 'CUSTOMER'] as const;
export const CHECKLIST_RESULTS = ['CONFORMS', 'NONCONFORMITY', 'OBSERVATION', 'NOT_APPLICABLE'] as const;

export class ChecklistItemDto {
  @IsOptional()
  @IsString()
  @Text(SHORT_TEXT)
  clause?: string;

  @IsString()
  @NotBlank('Every checklist question needs text')
  @Text(LONG_TEXT)
  requirement: string;
}

/** An audit plan: used to plan an audit and to change it while it is still PLANNED. */
export class AuditPlanDto {
  @IsString()
  @NotBlank('Give the audit a title')
  @Text(SHORT_TEXT)
  title: string;

  @IsIn(AUDIT_TYPES)
  type: (typeof AUDIT_TYPES)[number];

  @IsString()
  @NotBlank('Describe the audit scope')
  @Text(LONG_TEXT)
  scope: string;

  @IsOptional()
  @IsString()
  @Text(LONG_TEXT)
  criteria?: string;

  /** The department or process audited, or the supplier or customer organisation. */
  @IsString()
  @NotBlank('Name the auditee')
  @Text(SHORT_TEXT)
  auditee: string;

  @CalendarDate()
  plannedStart: string;

  @IsOptional()
  @CalendarDate()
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
  @ArrayMaxSize(200, { message: 'A checklist can have at most 200 questions' })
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
  @Text(LONG_TEXT)
  notes?: string;
}

export class IssueAuditReportDto {
  @IsString()
  @NotBlank('Write the audit conclusion before issuing the report')
  @Text(LONG_TEXT)
  conclusion: string;
}

export class CancelAuditDto {
  @IsString()
  @NotBlank('Give a reason for cancelling the audit')
  @Text(LONG_TEXT)
  reason: string;
}
