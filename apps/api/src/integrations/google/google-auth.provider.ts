import { HttpStatus } from '@nestjs/common';
import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import { ApiError } from '../../platform/http/api-error';

export const GOOGLE_AUTH_PROVIDER = Symbol('GOOGLE_AUTH_PROVIDER');

export interface GoogleIdentity {
  sub: string;
  email: string;
  firstName?: string;
  lastName?: string;
}

export interface GoogleAuthProvider {
  verifyIdToken(idToken: string): Promise<GoogleIdentity>;
}

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const CLOCK_SKEW_SECONDS = 60;

interface GoogleJwk extends JsonWebKey {
  kid?: string;
  alg?: string;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface GoogleClaims {
  iss?: string;
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  given_name?: string;
  family_name?: string;
  exp?: number;
  nbf?: number;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * Verifies Google Sign-In ID tokens locally using Google's JWKS public keys (RS256).
 * Caches keys according to Cache-Control max-age and refreshes on unknown kid.
 */
export class HttpGoogleAuthProvider implements GoogleAuthProvider {
  private cachedKeys = new Map<string, GoogleJwk>();
  private cacheExpiresAt = 0;

  constructor(
    private readonly clientId: string,
    private readonly jwksFetcher: () => Promise<{ keys: GoogleJwk[]; maxAgeSeconds: number }> = HttpGoogleAuthProvider.fetchGoogleJwks,
  ) {}

  static async fetchGoogleJwks(): Promise<{ keys: GoogleJwk[]; maxAgeSeconds: number }> {
    let res: Response;
    try {
      res = await fetch(GOOGLE_JWKS_URL, { signal: AbortSignal.timeout(8_000) });
    } catch {
      throw new ApiError('PROVIDER_ERROR', 'Could not reach Google to verify sign-in. Please try again.', HttpStatus.BAD_GATEWAY);
    }
    if (!res.ok) {
      throw new ApiError('PROVIDER_ERROR', 'Could not load Google signing keys. Please try again.', HttpStatus.BAD_GATEWAY);
    }
    const body = (await res.json()) as { keys?: GoogleJwk[] };
    const cc = res.headers.get('cache-control') ?? '';
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const maxAgeSeconds = maxAgeMatch ? Math.min(86_400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
    return { keys: body.keys ?? [], maxAgeSeconds };
  }

  async verifyIdToken(idToken: string): Promise<GoogleIdentity> {
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token is malformed.', HttpStatus.UNAUTHORIZED);
    }
    const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
    const header = decodeBase64UrlJson<JwtHeader>(headerB64);
    const claims = decodeBase64UrlJson<GoogleClaims>(payloadB64);
    if (!header || !claims || header.alg !== 'RS256' || !header.kid) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token is invalid.', HttpStatus.UNAUTHORIZED);
    }

    const jwk = await this.getKey(header.kid);
    if (!jwk) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token could not be verified.', HttpStatus.UNAUTHORIZED);
    }

    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    const signature = Buffer.from(sigB64, 'base64url');
    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    const validSig = verify('RSA-SHA256', signingInput, publicKey, signature);
    if (!validSig) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token signature is invalid.', HttpStatus.UNAUTHORIZED);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!claims.iss || !VALID_ISSUERS.has(claims.iss)) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token issuer is invalid.', HttpStatus.UNAUTHORIZED);
    }
    if (claims.aud !== this.clientId) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token audience mismatch.', HttpStatus.UNAUTHORIZED);
    }
    if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_SECONDS < nowSec) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token has expired.', HttpStatus.UNAUTHORIZED);
    }
    if (typeof claims.nbf === 'number' && claims.nbf - CLOCK_SKEW_SECONDS > nowSec) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token is not active yet.', HttpStatus.UNAUTHORIZED);
    }

    const verified = claims.email_verified === true || claims.email_verified === 'true';
    if (!claims.sub || !claims.email || !verified) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google account email is not verified.', HttpStatus.UNAUTHORIZED);
    }

    return {
      sub: claims.sub,
      email: claims.email.trim().toLowerCase(),
      firstName: claims.given_name?.trim() || undefined,
      lastName: claims.family_name?.trim() || undefined,
    };
  }

  private async getKey(kid: string): Promise<GoogleJwk | undefined> {
    if (Date.now() < this.cacheExpiresAt && this.cachedKeys.has(kid)) {
      return this.cachedKeys.get(kid);
    }
    const { keys, maxAgeSeconds } = await this.jwksFetcher();
    this.cachedKeys = new Map(keys.filter((k) => k.kid).map((k) => [k.kid!, k]));
    this.cacheExpiresAt = Date.now() + maxAgeSeconds * 1000;
    return this.cachedKeys.get(kid);
  }
}

export class UnconfiguredGoogleAuthProvider implements GoogleAuthProvider {
  async verifyIdToken(): Promise<GoogleIdentity> {
    throw new ApiError('GOOGLE_AUTH_UNAVAILABLE', 'Google sign-in is not configured on this environment.', HttpStatus.SERVICE_UNAVAILABLE);
  }
}
