import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';
import { NormalizeEmail } from '../../common/normalize-email.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_MESSAGE = 'may only contain lowercase letters, numbers, and single hyphens';

export class CreateTenantDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @Matches(SLUG_PATTERN, { message: `slug ${SLUG_MESSAGE}` })
  slug: string;

  @Matches(SLUG_PATTERN, { message: `subdomain ${SLUG_MESSAGE}` })
  subdomain: string;
}

export class UpdateTenantDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @Matches(SLUG_PATTERN, { message: `slug ${SLUG_MESSAGE}` })
  slug?: string;

  @IsOptional()
  @Matches(SLUG_PATTERN, { message: `subdomain ${SLUG_MESSAGE}` })
  subdomain?: string;
}

export class AssignTenantAdminDto {
  @NormalizeEmail()
  @IsEmail({ require_tld: false })
  email: string;

  @IsOptional()
  @IsString()
  name?: string;
}

export class UpdateTenantStatusDto {
  @IsIn(['ONBOARDING', 'ACTIVE', 'SUSPENDED'])
  status: 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED';
}
