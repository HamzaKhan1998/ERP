import { BadRequestException } from '@nestjs/common';

/** Passwords that were published in this repository's history and must never be used again. */
export const PUBLISHED_PASSWORDS: ReadonlySet<string> = new Set(['ChangeMe123!']);

export const MIN_PASSWORD_LENGTH = 12;

/** bcrypt ignores everything after the first 72 bytes, so longer passwords would be silently cut. */
export const MAX_PASSWORD_BYTES = 72;

/** Why a new password is not acceptable, or null when it is. */
export function passwordProblem(password: string): string | null {
  if (password.trim().length < MIN_PASSWORD_LENGTH) {
    return `The new password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return `The new password is too long (at most ${MAX_PASSWORD_BYTES} bytes; most characters are 1 byte).`;
  }
  if (PUBLISHED_PASSWORDS.has(password)) {
    return 'This password has been published and cannot be used. Choose a different one.';
  }
  return null;
}

export function assertAcceptablePassword(password: string) {
  const problem = passwordProblem(password);
  if (problem) throw new BadRequestException(problem);
}
