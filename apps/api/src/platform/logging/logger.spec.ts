import pino from 'pino';
import { Writable } from 'node:stream';
import { REDACT_PATHS } from './logger';

describe('log redaction (TRD 13)', () => {
  it('never writes passport numbers, NIN, OTPs or tokens', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const logger = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, sink);

    logger.info({
      code: '493021',
      refreshToken: 'rt-secret-value',
      user: { nin: '12345678901', passportNumber: 'A09876543', mfaSecret: 'JBSWY3DPEHPK3PXP' },
      req: { headers: { authorization: 'Bearer eyJhbGciOi', cookie: 'hj_at=abc; hj_rt=def' } },
      booking: { traveller: { nin: '10987654321' } },
    });

    const out = lines.join('');
    for (const secret of ['493021', 'rt-secret-value', '12345678901', 'A09876543', 'JBSWY3DPEHPK3PXP', 'eyJhbGciOi', 'hj_rt=def', '10987654321']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('[REDACTED]');
  });
});
