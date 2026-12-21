import {
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { NormalizeEmail } from '../../common/normalize-email.js';

export type DocumentLevelValue = 'LEVEL_1' | 'LEVEL_2' | 'LEVEL_3' | 'LEVEL_4';

/** Optional text fields from HTML forms arrive as '' when left blank. */
const isProvided = (value: unknown) => value !== undefined && value !== null && value !== '';

/** The editable content of a procedure version, shared by create and edit. */
export class ProcedureContentDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsNotEmpty()
  controlNumber: string;

  @IsString()
  @IsNotEmpty()
  versionLabel: string;

  @ValidateIf((dto: ProcedureContentDto) => isProvided(dto.effectiveDate))
  @IsDateString()
  effectiveDate?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  reviewIntervalYears?: number;

  @NormalizeEmail()
  @IsEmail({ require_tld: false }, { message: 'preparedByEmail must be a valid email address' })
  preparedByEmail: string;

  @NormalizeEmail()
  @IsEmail({ require_tld: false }, { message: 'reviewedByEmail must be a valid email address' })
  reviewedByEmail: string;

  @NormalizeEmail()
  @IsEmail({ require_tld: false }, { message: 'approvedByEmail must be a valid email address' })
  approvedByEmail: string;

  @IsOptional() @IsString() purpose?: string;
  @IsOptional() @IsString() scope?: string;
  @IsOptional() @IsString() responsibilities?: string;
  @IsOptional() @IsString() procedureContent?: string;
  @IsOptional() @IsString() recordsDescription?: string;
  @IsOptional() @IsString() relatedDocuments?: string;
  @IsOptional() @IsString() complianceNote?: string;
  @IsOptional() @IsString() complianceStandard?: string;
  @IsOptional() @IsString() complianceEdition?: string;
  @IsOptional() @IsString() complianceClause?: string;
  @IsOptional() @IsString() revisionPageNumber?: string;
  @IsOptional() @IsString() revisionDescription?: string;
}

export class CreateProcedureDto extends ProcedureContentDto {
  @IsOptional()
  @IsString()
  tenantSlug?: string;

  @IsInt()
  @Min(1)
  revisionNumber: number;
}

/** Edits to a draft or returned procedure. Applies to its latest (unapproved) version. */
export class UpdateProcedureDto extends ProcedureContentDto {}

export class DocumentDecisionDto {
  @IsIn(['APPROVED', 'RETURNED_FOR_CORRECTION'])
  decision: 'APPROVED' | 'RETURNED_FOR_CORRECTION';

  @IsOptional()
  @IsString()
  comment?: string;
}

export class CreateChangeRequestDto {
  @IsUUID()
  documentId: string;

  @IsString()
  @IsNotEmpty()
  existingRequirement: string;

  @IsString()
  @IsNotEmpty()
  proposedChange: string;

  @IsString()
  @IsNotEmpty()
  reason: string;
}

export class ReviewChangeRequestDto {
  @IsIn(['ACCEPTED_FOR_CHANGE', 'REJECTED'])
  decision: 'ACCEPTED_FOR_CHANGE' | 'REJECTED';

  @IsOptional()
  @IsString()
  comment?: string;
}

export class IncorporateChangeRequestDto {
  @IsOptional()
  @IsString()
  versionLabel?: string;
}

export class PeriodicReviewDto {
  @IsUUID()
  versionId: string;

  @IsIn(['REMAINS_VALID', 'REVISION_REQUIRED', 'RETIRED', 'RETURNED_FOR_CLARIFICATION'])
  outcome: 'REMAINS_VALID' | 'REVISION_REQUIRED' | 'RETIRED' | 'RETURNED_FOR_CLARIFICATION';

  @IsOptional()
  @IsString()
  comments?: string;

  @IsOptional()
  @IsString()
  referencesChecked?: string;

  @ValidateIf((dto: PeriodicReviewDto) => isProvided(dto.nextReviewDate))
  @IsDateString()
  nextReviewDate?: string;
}
