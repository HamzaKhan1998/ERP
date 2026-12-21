import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

/** Wrong passwords allowed for one email from one address within the window. */
export const MAX_FAILURES_PER_ACCOUNT = 5;
/** Wrong passwords allowed from one address, across all emails, within the window (credential stuffing). */
export const MAX_FAILURES_PER_ADDRESS = 30;
/** How long failures are remembered, and how long an account stays locked. */
export const LOCKOUT_MS = 15 * 60 * 1000;

export const TOO_MANY_ATTEMPTS = 'Too many sign-in attempts. Try again in 15 minutes.';

export function tooManyAttempts() {
  return new HttpException(TOO_MANY_ATTEMPTS, HttpStatus.TOO_MANY_REQUESTS);
}

/**
 * Counts wrong passwords per (address, email) and per address in memory, so guessing is slowed
 * for every email, including ones with no account, and the response does not reveal which emails
 * exist. The account-level lockout in the database covers attempts spread across addresses.
 * Memory is per backend process: run one instance, or move this to a shared store before scaling out.
 */
@Injectable()
export class LoginThrottleService {
  private readonly failures = new Map<string, number[]>();

  /** Throws 429 when this address, or this address and email, has failed too often recently. */
  assertAllowed(address: string, email: string) {
    if (
      this.recent(this.accountKey(address, email)) >= MAX_FAILURES_PER_ACCOUNT ||
      this.recent(this.addressKey(address)) >= MAX_FAILURES_PER_ADDRESS
    ) {
      throw tooManyAttempts();
    }
  }

  recordFailure(address: string, email: string) {
    const now = Date.now();
    for (const key of [this.accountKey(address, email), this.addressKey(address)]) {
      this.failures.set(key, [...this.prune(key, now), now]);
    }
    if (this.failures.size > 50_000) this.sweep(now);
  }

  recordSuccess(address: string, email: string) {
    this.failures.delete(this.accountKey(address, email));
  }

  private recent(key: string) {
    return this.prune(key, Date.now()).length;
  }

  private prune(key: string, now: number) {
    const kept = (this.failures.get(key) ?? []).filter((at) => now - at < LOCKOUT_MS);
    if (kept.length) this.failures.set(key, kept);
    else this.failures.delete(key);
    return kept;
  }

  /** Drops expired entries so memory stays bounded under a flood of distinct emails. */
  private sweep(now: number) {
    for (const key of [...this.failures.keys()]) this.prune(key, now);
  }

  private accountKey(address: string, email: string) {
    return `account:${address}:${email.trim().toLowerCase()}`;
  }

  private addressKey(address: string) {
    return `address:${address}`;
  }
}
