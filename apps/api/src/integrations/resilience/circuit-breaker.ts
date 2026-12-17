import { Logger } from '@nestjs/common';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  name: string;
  /** Consecutive transient failures required to open the circuit. Default: 5. */
  failureThreshold?: number;
  /** How long the circuit stays open before allowing a half-open probe. Default: 30_000 ms. */
  cooldownMs?: number;
  /** Predicate deciding if an error counts as a transient outage (defaults to true). */
  isTransientError?: (err: unknown) => boolean;
  /** Clock override for deterministic tests. */
  now?: () => number;
}

export class CircuitOpenError extends Error {
  constructor(
    public readonly circuitName: string,
    public readonly retryAfterMs: number,
  ) {
    super(`Circuit breaker "${circuitName}" is open; retry in ${Math.ceil(retryAfterMs / 1000)}s.`);
    this.name = 'CircuitOpenError';
  }
}

/**
 * Lightweight, zero-dependency circuit breaker for external provider calls
 * (Paystack, Termii, WhatsApp). Prevents cascading latency/thread exhaustion
 * during upstream outages while automatically probing recovery after cooldown.
 */
export class CircuitBreaker {
  private readonly logger: Logger;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly isTransientError: (err: unknown) => boolean;
  private readonly now: () => number;

  private state: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private openedAt = 0;

  constructor(private readonly opts: CircuitBreakerOptions) {
    this.logger = new Logger(`CircuitBreaker:${opts.name}`);
    this.failureThreshold = opts.failureThreshold ?? 5;
    this.cooldownMs = opts.cooldownMs ?? 30_000;
    this.isTransientError = opts.isTransientError ?? (() => true);
    this.now = opts.now ?? Date.now;
  }

  getState(): CircuitState {
    if (this.state === 'OPEN' && this.now() - this.openedAt >= this.cooldownMs) {
      return 'HALF_OPEN';
    }
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const current = this.getState();
    if (current === 'OPEN') {
      const remaining = Math.max(0, this.cooldownMs - (this.now() - this.openedAt));
      throw new CircuitOpenError(this.opts.name, remaining);
    }

    if (current === 'HALF_OPEN' && this.state === 'OPEN') {
      this.state = 'HALF_OPEN';
      this.logger.warn(`Circuit "${this.opts.name}" entering HALF_OPEN probe`);
    }

    try {
      const result = await fn();
      if (this.state !== 'CLOSED' || this.consecutiveFailures > 0) {
        if (this.state !== 'CLOSED') {
          this.logger.log(`Circuit "${this.opts.name}" recovered and CLOSED`);
        }
        this.state = 'CLOSED';
        this.consecutiveFailures = 0;
      }
      return result;
    } catch (err) {
      if (this.isTransientError(err)) {
        this.consecutiveFailures++;
        if (this.state === 'HALF_OPEN' || this.consecutiveFailures >= this.failureThreshold) {
          this.state = 'OPEN';
          this.openedAt = this.now();
          this.logger.error(
            { failures: this.consecutiveFailures, cooldownMs: this.cooldownMs },
            `Circuit "${this.opts.name}" OPENED after transient provider failures`,
          );
        }
      }
      throw err;
    }
  }
}
