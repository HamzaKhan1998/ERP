import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class TenantLoginDto {
  @IsString()
  @IsNotEmpty()
  subdomain: string;

  @IsEmail({ require_tld: false })
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}

export class PlatformLoginDto {
  @IsEmail({ require_tld: false })
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}
