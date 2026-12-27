import type { ApiErrorBody, ErrorCode } from '@hajjly/shared';
import { toast } from './toast';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK_ERROR',
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

let csrfPending: Promise<string> | null = null;
async function ensureCsrf(): Promise<string> {
  const existing = readCookie('hj_csrf');
  if (existing) return existing;
  csrfPending ??= (async () => {
    const res = await fetch(`${API_URL}/auth/csrf`, { credentials: 'include' });
    if (!res.ok) throw new ApiClientError(res.status, 'NETWORK_ERROR', 'Could not initialise session security token.');
    const body = (await res.json()) as { csrfToken?: string };
    if (!body?.csrfToken) throw new ApiClientError(500, 'NETWORK_ERROR', 'Missing CSRF token in response.');
    return body.csrfToken;
  })().finally(() => {
    csrfPending = null;
  });
  return csrfPending;
}

// One refresh at a time, shared by every request that got a 401 (avoids
// rotating the same refresh token twice, which the API treats as theft).
let refreshing: Promise<boolean> | null = null;
function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', 'x-csrf-token': await ensureCsrf() },
        body: '{}',
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}, retried = false): Promise<T> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { ...init.headers };
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (init.body !== undefined && !isForm) headers['content-type'] = 'application/json';
  if (method !== 'GET') {
    toast.dismissError(); // trying again: the last error no longer applies
    headers['x-csrf-token'] = await ensureCsrf();
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: init.body === undefined ? undefined : isForm ? (init.body as FormData) : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'You appear to be offline. Check your connection and try again.');
  }

  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    if (await refreshSession()) return api<T>(path, init, true);
  }
  if (res.status === 204) return undefined as T;

  const data = (await res.json().catch(() => ({}))) as T | ApiErrorBody;
  if (!res.ok) {
    const err = (data as ApiErrorBody).error;
    throw new ApiClientError(res.status, err?.code ?? 'INTERNAL_ERROR', err?.message ?? 'Something went wrong.', err?.details);
  }
  return data as T;
}

/** Downloads a file the API serves (e.g. a CSV manifest) with the session cookies, then saves it. */
export async function downloadFile(path: string, fallbackName: string, retried = false): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { credentials: 'include' });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'You appear to be offline. Check your connection and try again.');
  }
  if (res.status === 401 && !retried && (await refreshSession())) return downloadFile(path, fallbackName, true);
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as ApiErrorBody).error;
    throw new ApiClientError(res.status, err?.code ?? 'INTERNAL_ERROR', err?.message ?? 'Download failed.');
  }
  const name = res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Money endpoints need an Idempotency-Key (TRD 10.1). Make one per user action, reuse it on retry. */
export const idempotencyKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
