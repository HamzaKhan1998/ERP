import { Logger } from '@nestjs/common';

/** Used only on a developer's machine when JWT_SECRET is not set. Anyone who can read this code knows it. */
const DEVELOPMENT_SECRET = 'development-only-change-this-secret';
const MINIMUM_PRODUCTION_LENGTH = 32;

/**
 * The key that signs and verifies login tokens. Whoever knows it can create a valid token
 * for any account, so with NODE_ENV=production the backend refuses to start unless
 * JWT_SECRET is set to a long, random value. In development it falls back to a fixed
 * secret, with a warning.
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
      secret === DEVELOPMENT_SECRET ||
      secret.length < MINIMUM_PRODUCTION_LENGTH
    ) {
      throw new Error(
        `JWT_SECRET is too weak for production: use a random value of at least ${MINIMUM_PRODUCTION_LENGTH} characters, not the development secret.`,
      );
    }
    return secret;
  }

  if (secret) return secret;
  new Logger('Auth').warn(
    'JWT_SECRET is not set, so login tokens are signed with the development-only secret. Never run like this on a server.',
  );
  return DEVELOPMENT_SECRET;
}
