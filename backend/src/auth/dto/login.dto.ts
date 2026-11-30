import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class TenantLoginDto {
  @IsString()
  @IsNotEmpty()
  subdomain: string;

  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}

export class PlatformLoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}
