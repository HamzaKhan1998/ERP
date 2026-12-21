import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { NormalizeEmail } from '../../common/normalize-email.js';

/** Roles offered by the Tenant Admin page. Only "Tenant Admin" grants admin access. */
export const MEMBER_ROLES = ['MEMBER', 'Tenant Admin', 'Document Owner', 'Reviewer', 'Approver'] as const;

export class CreateMemberDto {
  @NormalizeEmail()
  @IsEmail({ require_tld: false })
  email: string;

  @IsIn(MEMBER_ROLES)
  role: string;

  @IsString()
  @IsNotEmpty()
  designation: string;

  @IsOptional()
  @IsString()
  department?: string;
}

export class UpdateMemberDto {
  @IsOptional()
  @IsIn(MEMBER_ROLES)
  role?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  designation?: string;

  @IsOptional()
  @IsString()
  department?: string;
}

export class MemberResponseDto {
  id: string;
  email: string;
  name: string;
  role: string;
  designation: string;
  status: 'active' | 'pending' | 'inactive';
  dateAdded: string;
  department?: string;
}
