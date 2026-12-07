import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export const FORM_FIELD_TYPES = ['TEXT', 'TEXTAREA', 'NUMBER', 'DATE', 'SELECT', 'CHECKBOX', 'FILE'] as const;
export type FormFieldTypeValue = (typeof FORM_FIELD_TYPES)[number];

export class FormFieldDefinitionDto {
  @IsString()
  @Matches(/^\S+$/, { message: 'fieldKey must not be empty or contain spaces' })
  fieldKey: string;

  @IsString()
  @IsNotEmpty()
  label: string;

  @IsIn(FORM_FIELD_TYPES)
  type: FormFieldTypeValue;

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @ValidateIf((field: FormFieldDefinitionDto) => field.type === 'SELECT' || field.options !== undefined)
  @IsArray()
  @ArrayMinSize(1, { message: 'Dropdown fields need at least one option' })
  @IsString({ each: true })
  options?: string[];
}

/** The editable definition of a form template, shared by create and edit. */
export class FormTemplateContentDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsNotEmpty()
  controlNumber: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  documentId?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'At least one form field is required' })
  @ValidateNested({ each: true })
  @Type(() => FormFieldDefinitionDto)
  fields: FormFieldDefinitionDto[];
}

export class CreateFormTemplateDto extends FormTemplateContentDto {
  /** The person who approves revision 1. If given, the revision is submitted for approval straight away. */
  @IsOptional()
  @IsUUID()
  approverId?: string;
}

/** Edits to a template whose latest revision is a draft (never submitted, or returned). */
export class UpdateFormTemplateDto extends FormTemplateContentDto {}

export class SubmitFormVersionDto {
  @IsUUID()
  approverId: string;
}

export class FormVersionDecisionDto {
  @IsIn(['APPROVED', 'RETURNED_FOR_CORRECTION'])
  decision: 'APPROVED' | 'RETURNED_FOR_CORRECTION';

  @IsOptional()
  @IsString()
  comment?: string;
}

export class CreateQualityRecordDto {
  @IsUUID()
  templateId: string;

  @IsOptional()
  @IsUUID()
  documentId?: string;

  @IsOptional()
  @IsUUID()
  versionId?: string;

  @IsObject()
  values: Record<string, unknown>;
}
