import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../common/normalize-email.js';

export class TenantLoginDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @IsNotEmpty()
  subdomain: string;

  @NormalizeEmail()
  @IsEmail({ require_tld: false })
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}

export class PlatformLoginDto {
  @NormalizeEmail()
  @IsEmail({ require_tld: false })
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  currentPassword: string;

  // Length and content rules are checked in the service (see password-policy.ts);
  // this only stops oversized bodies before bcrypt sees them.
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  newPassword: string;
}
