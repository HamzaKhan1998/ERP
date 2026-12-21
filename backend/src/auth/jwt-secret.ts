import { randomBytes } from 'node:crypto';
import { Logger } from '@nestjs/common';

/** The old fixed development secret. Anyone who can read this repository knows it, so it is always refused. */
const PUBLISHED_DEVELOPMENT_SECRET = 'development-only-change-this-secret';
const MINIMUM_PRODUCTION_LENGTH = 32;

/**
 * The key that signs and verifies login tokens. Whoever knows it can create a valid token
 * for any account, so with NODE_ENV=production the backend refuses to start unless
 * JWT_SECRET is set to a long, random value. The old published development secret is refused
 * everywhere. Without JWT_SECRET outside production, a random secret is generated each time
 * the backend starts: nobody can forge tokens, and everyone signs in again after a restart.
 */
export function resolveJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.JWT_SECRET?.trim();
  const production = env.NODE_ENV === 'production';

  if (production) {
    if (!secret) {
      throw new Error(
        'JWT_SECRET is not set. With NODE_ENV=production the backend will not start without it. ' +
          `Set JWT_SECRET to a random value of at least ${MINIMUM_PRODUCTION_LENGTH} characters, ` +
          "for example the output of: node -e \"console.log(require('crypto').randomBytes(48).toString('base64'))\"",
      );
    }
    if (
      secret === PUBLISHED_DEVELOPMENT_SECRET ||
      secret.length < MINIMUM_PRODUCTION_LENGTH
    ) {
      throw new Error(
        `JWT_SECRET is too weak for production: use a random value of at least ${MINIMUM_PRODUCTION_LENGTH} characters, not the development secret.`,
      );
    }
    return secret;
  }

  if (secret === PUBLISHED_DEVELOPMENT_SECRET) {
    throw new Error('JWT_SECRET is set to the published development secret; remove it or use a random value.');
  }
  if (secret) return secret;
  new Logger('Auth').warn(
    'JWT_SECRET is not set: using a random secret for this run. Sessions end when the backend restarts; set JWT_SECRET to keep them.',
  );
  return randomBytes(48).toString('base64');
}
