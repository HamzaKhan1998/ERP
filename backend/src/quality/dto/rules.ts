import { IsISO8601, Matches, MaxLength, ValidationOptions } from 'class-validator';
import { applyDecorators } from '@nestjs/common';

/** Short single-line text such as a title, clause, or party name. */
export const SHORT_TEXT = 200;
/** Longer free text such as a description, root cause, or notes. */
export const LONG_TEXT = 10_000;

/** A string with at least one non-space character (spaces-only counts as empty). */
export function NotBlank(message?: string) {
  return Matches(/\S/, { message: message ?? '$property must not be empty' });
}

/** A text field with a length limit. */
export function Text(max: number, options?: ValidationOptions) {
  return MaxLength(max, { message: `$property must be at most ${max} characters`, ...options });
}

/** A real calendar date (YYYY-MM-DD or a full ISO timestamp); 2026-02-30 is rejected. */
export function CalendarDate() {
  return applyDecorators(IsISO8601({ strict: true, strictSeparator: true }, { message: '$property must be a valid date (YYYY-MM-DD)' }));
}
