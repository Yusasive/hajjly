import { base32Decode, base32Encode, generateTotpSecret, hotp, otpauthUrl, totpStep, verifyTotp } from './totp';

describe('TOTP (RFC 6238)', () => {
  // RFC 6238 Appendix B test vectors for SHA1 (8 digits), secret "12345678901234567890".
  const key = Buffer.from('12345678901234567890', 'ascii');
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('matches the RFC vector at T=%i', (seconds, expected) => {
    expect(hotp(key, Math.floor(seconds / 30), 8)).toBe(expected);
  });

  it('round-trips base32', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
    expect(base32Encode(key)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('accepts the current code and one step of drift, and rejects older codes', () => {
    const secret = base32Encode(key);
    const now = 1_800_000_000_000;
    const step = totpStep(now);
    const at = (s: number) => hotp(key, s);
    expect(verifyTotp(secret, at(step), now)).toBe(step);
    expect(verifyTotp(secret, at(step - 1), now)).toBe(step - 1);
    expect(verifyTotp(secret, at(step + 1), now)).toBe(step + 1);
    expect(verifyTotp(secret, at(step - 2), now)).toBeNull();
    expect(verifyTotp(secret, 'abcdef', now)).toBeNull();
  });

  it('builds an otpauth URL authenticator apps understand', () => {
    expect(otpauthUrl('JBSWY3DPEHPK3PXP', 'admin@hajjly.com')).toBe(
      'otpauth://totp/Hajjly%3Aadmin%40hajjly.com?secret=JBSWY3DPEHPK3PXP&issuer=Hajjly&algorithm=SHA1&digits=6&period=30',
    );
  });
});
