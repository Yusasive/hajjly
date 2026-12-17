import { HttpStatus } from '@nestjs/common';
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

/**
 * Verifies a Google Sign-In ID token via Google's tokeninfo endpoint.
 * Validates audience (GOOGLE_CLIENT_ID) and email_verified before accepting.
 */
export class HttpGoogleAuthProvider implements GoogleAuthProvider {
  constructor(private readonly clientId: string) {}

  async verifyIdToken(idToken: string): Promise<GoogleIdentity> {
    const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    } catch {
      throw new ApiError('PROVIDER_ERROR', 'Could not verify Google sign-in. Please try again.', HttpStatus.BAD_GATEWAY);
    }

    if (!res.ok) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token is invalid or expired.', HttpStatus.UNAUTHORIZED);
    }

    const data = (await res.json()) as {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      given_name?: string;
      family_name?: string;
    };

    const verified = data.email_verified === true || data.email_verified === 'true';
    if (data.aud !== this.clientId || !data.sub || !data.email || !verified) {
      throw new ApiError('INVALID_CREDENTIALS', 'Google account could not be verified.', HttpStatus.UNAUTHORIZED);
    }

    return {
      sub: data.sub,
      email: data.email.trim().toLowerCase(),
      firstName: data.given_name?.trim() || undefined,
      lastName: data.family_name?.trim() || undefined,
    };
  }
}

export class UnconfiguredGoogleAuthProvider implements GoogleAuthProvider {
  async verifyIdToken(): Promise<GoogleIdentity> {
    throw new ApiError('GOOGLE_AUTH_UNAVAILABLE', 'Google sign-in is not configured on this environment.', HttpStatus.SERVICE_UNAVAILABLE);
  }
}
