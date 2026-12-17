import { CircuitBreaker, CircuitOpenError } from './circuit-breaker';

describe('CircuitBreaker', () => {
  it('opens after reaching failureThreshold and fails fast until cooldown elapses', async () => {
    let clock = 1_000;
    const breaker = new CircuitBreaker({
      name: 'test-provider',
      failureThreshold: 3,
      cooldownMs: 10_000,
      now: () => clock,
    });

    const fail = () => Promise.reject(new Error('upstream 503'));
    await expect(breaker.execute(fail)).rejects.toThrow('upstream 503');
    await expect(breaker.execute(fail)).rejects.toThrow('upstream 503');
    expect(breaker.getState()).toBe('CLOSED');

    await expect(breaker.execute(fail)).rejects.toThrow('upstream 503');
    expect(breaker.getState()).toBe('OPEN');

    // While open, calls fail fast without invoking fn
    const spy = jest.fn().mockResolvedValue('ok');
    await expect(breaker.execute(spy)).rejects.toBeInstanceOf(CircuitOpenError);
    expect(spy).not.toHaveBeenCalled();

    // After cooldown, half-open probe succeeds and closes circuit
    clock += 10_000;
    expect(breaker.getState()).toBe('HALF_OPEN');
    await expect(breaker.execute(spy)).resolves.toBe('ok');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(breaker.getState()).toBe('CLOSED');
  });

  it('re-opens immediately if the half-open probe fails', async () => {
    let clock = 1_000;
    const breaker = new CircuitBreaker({
      name: 'test-provider',
      failureThreshold: 2,
      cooldownMs: 5_000,
      now: () => clock,
    });

    const fail = () => Promise.reject(new Error('timeout'));
    await expect(breaker.execute(fail)).rejects.toThrow('timeout');
    await expect(breaker.execute(fail)).rejects.toThrow('timeout');
    expect(breaker.getState()).toBe('OPEN');

    clock += 5_000;
    expect(breaker.getState()).toBe('HALF_OPEN');
    await expect(breaker.execute(fail)).rejects.toThrow('timeout');
    expect(breaker.getState()).toBe('OPEN');
  });

  it('ignores non-transient errors (e.g. HTTP 4xx validation errors)', async () => {
    const breaker = new CircuitBreaker({
      name: 'paystack',
      failureThreshold: 2,
      isTransientError: (err) => !(err instanceof Error && err.message.startsWith('400')),
    });

    const clientErr = () => Promise.reject(new Error('400 invalid account'));
    await expect(breaker.execute(clientErr)).rejects.toThrow('400');
    await expect(breaker.execute(clientErr)).rejects.toThrow('400');
    await expect(breaker.execute(clientErr)).rejects.toThrow('400');
    expect(breaker.getState()).toBe('CLOSED');
  });
});
