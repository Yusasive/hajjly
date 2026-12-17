import { generateKeyPairSync, sign } from 'node:crypto';
import { ApiError } from '../../platform/http/api-error';
import { HttpGoogleAuthProvider } from './google-auth.provider';

describe('HttpGoogleAuthProvider (local JWKS verification)', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-kid-1', alg: 'RS256' };
  const clientId = 'test-google-client-id.apps.googleusercontent.com';

  function signJwt(payload: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid: 'test-kid-1' }): string {
    const h = Buffer.from(JSON.stringify(header)).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
    return `${h}.${p}.${sig}`;
  }

  async function expectApiError(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
    try {
      await promise;
      throw new Error('Expected promise to reject');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const body = (err as ApiError).getResponse() as { error: { code: string; message: string } };
      expect(body.error.code).toBe('INVALID_CREDENTIALS');
      expect(body.error.message).toMatch(pattern);
    }
  }

  const validClaims = () => ({
    iss: 'https://accounts.google.com',
    aud: clientId,
    sub: 'google-sub-123',
    email: 'Aisha@Example.com',
    email_verified: true,
    given_name: 'Aisha',
    family_name: 'Bello',
    exp: Math.floor(Date.now() / 1000) + 3600,
  });

  it('verifies a valid RS256 Google ID token locally and caches JWKS', async () => {
    const fetcher = jest.fn().mockResolvedValue({ keys: [jwk], maxAgeSeconds: 3600 });
    const provider = new HttpGoogleAuthProvider(clientId, fetcher);

    const token = signJwt(validClaims());
    const id1 = await provider.verifyIdToken(token);
    const id2 = await provider.verifyIdToken(token);

    expect(id1).toEqual({ sub: 'google-sub-123', email: 'aisha@example.com', firstName: 'Aisha', lastName: 'Bello' });
    expect(id2).toEqual(id1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('rejects expired, wrong-audience, wrong-issuer, unverified, and tampered tokens', async () => {
    const fetcher = jest.fn().mockResolvedValue({ keys: [jwk], maxAgeSeconds: 3600 });
    const provider = new HttpGoogleAuthProvider(clientId, fetcher);

    await expectApiError(provider.verifyIdToken(signJwt({ ...validClaims(), exp: Math.floor(Date.now() / 1000) - 120 })), /expired/);
    await expectApiError(provider.verifyIdToken(signJwt({ ...validClaims(), aud: 'wrong-client-id' })), /audience/);
    await expectApiError(provider.verifyIdToken(signJwt({ ...validClaims(), iss: 'https://evil.example' })), /issuer/);
    await expectApiError(provider.verifyIdToken(signJwt({ ...validClaims(), email_verified: false })), /not verified/);

    const valid = signJwt(validClaims());
    const [h, p, s] = valid.split('.');
    const tampered = `${h}.${p}.${s!.slice(0, -4)}AAAA`;
    await expectApiError(provider.verifyIdToken(tampered), /signature/);
  });
});
