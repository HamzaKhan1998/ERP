import { IsBoolean, IsDateString, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, ValidateIf } from 'class-validator';

export const FINDING_SOURCES = ['AUDIT', 'NONCONFORMANCE', 'CUSTOMER_COMPLAINT', 'SUPPLIER_ISSUE'] as const;
export const FINDING_SEVERITIES = ['MAJOR', 'MINOR', 'OBSERVATION'] as const;
export const CAPA_ACTION_TYPES = ['CORRECTION', 'CORRECTIVE', 'PREVENTIVE'] as const;

export class CreateFindingDto {
  @IsIn(FINDING_SOURCES)
  source: (typeof FINDING_SOURCES)[number];

  @IsIn(FINDING_SEVERITIES)
  severity: (typeof FINDING_SEVERITIES)[number];

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsOptional()
  @IsString()
  evidence?: string;

  /** The customer or supplier concerned; required for customer complaints and supplier issues. */
  @ValidateIf((dto: CreateFindingDto) => dto.source === 'CUSTOMER_COMPLAINT' || dto.source === 'SUPPLIER_ISSUE')
  @IsString()
  @IsNotEmpty({ message: 'Name the customer or supplier concerned' })
  externalParty?: string;

  @IsOptional()
  @IsString()
  productOrProcess?: string;

  /** A related controlled document, such as the procedure that was not followed. */
  @IsOptional()
  @IsUUID()
  documentId?: string;

  /** Required when source is AUDIT. */
  @ValidateIf((dto: CreateFindingDto) => dto.source === 'AUDIT')
  @IsUUID()
  auditId?: string;

  @IsOptional()
  @IsUUID()
  checklistItemId?: string;
}

export class CloseFindingDto {
  @IsString()
  @IsNotEmpty({ message: 'Explain why no corrective action is needed' })
  note: string;
}

export class OpenCapaDto {
  @IsUUID()
  ownerId: string;

  @IsUUID()
  verifierId: string;

  @IsDateString()
  dueDate: string;
}

export class UpdateCapaDto {
  @IsOptional()
  @IsString()
  containment?: string;

  @IsOptional()
  @IsString()
  rootCauseMethod?: string;

  @IsOptional()
  @IsString()
  rootCause?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;
}

export class CreateCapaActionDto {
  @IsIn(CAPA_ACTION_TYPES)
  type: (typeof CAPA_ACTION_TYPES)[number];

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsUUID()
  ownerId: string;

  @IsDateString()
  dueDate: string;
}

export class CompleteCapaActionDto {
  @IsOptional()
  @IsString()
  note?: string;
}

export class VerifyCapaDto {
  @IsBoolean()
  effective: boolean;

  @ValidateIf((dto: VerifyCapaDto) => !dto.effective)
  @IsString()
  @IsNotEmpty({ message: 'Explain why the actions were not effective' })
  note?: string;
}
