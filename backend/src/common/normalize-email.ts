import { Transform } from 'class-transformer';

/**
 * Email addresses are stored and compared in lower case without surrounding spaces, so
 * "Bob@x.com" and "bob@x.com" are the same account (the database refuses mixed-case values).
 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Applies normalizeEmail to a request field before it is validated. */
export function NormalizeEmail() {
  return Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? normalizeEmail(value) : value));
}
