import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, ValidateIf } from 'class-validator';
import { CalendarDate, LONG_TEXT, NotBlank, SHORT_TEXT, Text } from './rules.js';

export const FINDING_SOURCES = ['AUDIT', 'NONCONFORMANCE', 'CUSTOMER_COMPLAINT', 'SUPPLIER_ISSUE'] as const;
export const FINDING_SEVERITIES = ['MAJOR', 'MINOR', 'OBSERVATION'] as const;
export const CAPA_ACTION_TYPES = ['CORRECTION', 'CORRECTIVE', 'PREVENTIVE'] as const;

export class CreateFindingDto {
  @IsIn(FINDING_SOURCES)
  source: (typeof FINDING_SOURCES)[number];

  @IsIn(FINDING_SEVERITIES)
  severity: (typeof FINDING_SEVERITIES)[number];

  @IsString()
  @NotBlank('Give the finding a title')
  @Text(SHORT_TEXT)
  title: string;

  @IsString()
  @NotBlank('Describe what happened')
  @Text(LONG_TEXT)
  description: string;

  @IsOptional()
  @IsString()
  @Text(LONG_TEXT)
  evidence?: string;

  /** The customer or supplier concerned; required for customer complaints and supplier issues. */
  @ValidateIf((dto: CreateFindingDto) => dto.source === 'CUSTOMER_COMPLAINT' || dto.source === 'SUPPLIER_ISSUE' || dto.externalParty !== undefined)
  @IsString()
  @NotBlank('Name the customer or supplier concerned')
  @Text(SHORT_TEXT)
  externalParty?: string;

  @IsOptional()
  @IsString()
  @Text(SHORT_TEXT)
  productOrProcess?: string;

  /** A related controlled document, such as the procedure that was not followed. */
  @IsOptional()
  @IsUUID()
  documentId?: string;

  /** Required when source is AUDIT. */
  @ValidateIf((dto: CreateFindingDto) => dto.source === 'AUDIT' || dto.auditId !== undefined)
  @IsUUID()
  auditId?: string;

  @IsOptional()
  @IsUUID()
  checklistItemId?: string;
}

export class CloseFindingDto {
  @IsString()
  @NotBlank('Explain why no corrective action is needed')
  @Text(LONG_TEXT)
  note: string;
}

export class OpenCapaDto {
  @IsUUID()
  ownerId: string;

  @IsUUID()
  verifierId: string;

  @CalendarDate()
  dueDate: string;
}

export class UpdateCapaDto {
  @IsOptional()
  @IsString()
  @Text(LONG_TEXT)
  containment?: string;

  @IsOptional()
  @IsString()
  @Text(SHORT_TEXT)
  rootCauseMethod?: string;

  @IsOptional()
  @IsString()
  @Text(LONG_TEXT)
  rootCause?: string;

  @IsOptional()
  @CalendarDate()
  dueDate?: string;
}

/** Hands a CAPA to a different owner or verifier (quality lead). */
export class ReassignCapaDto {
  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @IsOptional()
  @IsUUID()
  verifierId?: string;
}

export class CreateCapaActionDto {
  @IsIn(CAPA_ACTION_TYPES)
  type: (typeof CAPA_ACTION_TYPES)[number];

  @IsString()
  @NotBlank('Describe the action')
  @Text(LONG_TEXT)
  description: string;

  @IsUUID()
  ownerId: string;

  @CalendarDate()
  dueDate: string;
}

export class CompleteCapaActionDto {
  @IsOptional()
  @IsString()
  @Text(LONG_TEXT)
  note?: string;
}

export class VerifyCapaDto {
  @IsBoolean()
  effective: boolean;

  /** Required (not blank) when not effective; checked in the service. */
  @IsOptional()
  @IsString()
  @Text(LONG_TEXT)
  note?: string;
}
