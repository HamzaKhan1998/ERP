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
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'fieldKey may only contain letters, numbers, underscores, and hyphens' })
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

export class CreateFormTemplateDto {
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
