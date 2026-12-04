import { randomBytes } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import type { AppConfig } from '../../../platform/config/config';

export const COOKIE = {
  ACCESS: 'hj_at',
  REFRESH: 'hj_rt',
  CSRF: 'hj_csrf',
} as const;

export const CSRF_HEADER = 'x-csrf-token';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

/**
 * Cookies are HttpOnly, Secure (outside local dev), SameSite=Lax and scoped to
 * COOKIE_DOMAIN (.hajjly.com), so hajjly.com and api.hajjly.com share them as
 * the same site (TRD 9.1).
 */
function base(config: AppConfig): CookieOptions {
  return { secure: config.secureCookies, sameSite: 'lax', domain: config.COOKIE_DOMAIN, path: '/' };
}

export function setSessionCookies(
  res: Response,
  config: AppConfig,
  tokens: { accessToken: string; accessTtlSeconds: number; refreshToken: string; refreshExpiresAt: Date },
): string {
  res.cookie(COOKIE.ACCESS, tokens.accessToken, { ...base(config), httpOnly: true, maxAge: tokens.accessTtlSeconds * 1000 });
  res.cookie(COOKIE.REFRESH, tokens.refreshToken, {
    ...base(config),
    httpOnly: true,
    path: REFRESH_COOKIE_PATH,
    expires: tokens.refreshExpiresAt,
  });
  return setCsrfCookie(res, config);
}

/** Double-submit CSRF token: readable by the web app, echoed back in a header. */
export function setCsrfCookie(res: Response, config: AppConfig): string {
  const token = randomBytes(24).toString('base64url');
  res.cookie(COOKIE.CSRF, token, { ...base(config), httpOnly: false });
  return token;
}

export function clearSessionCookies(res: Response, config: AppConfig): void {
  res.clearCookie(COOKIE.ACCESS, base(config));
  res.clearCookie(COOKIE.REFRESH, { ...base(config), path: REFRESH_COOKIE_PATH });
}
