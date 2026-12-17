'use client';

import type { SessionResult } from '@hajjly/shared';
import { useEffect, useRef, useState } from 'react';
import { api, ApiClientError } from '@/lib/api';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsId {
  initialize(opts: { client_id: string; callback: (res: GoogleCredentialResponse) => void }): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleAccountsId } };
  }
}

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

/**
 * Loads Google Identity Services on demand and renders the official "Continue with Google" button.
 * Only shown when NEXT_PUBLIC_GOOGLE_CLIENT_ID is configured.
 */
export function GoogleSsoButton({
  onSuccess,
  onError,
}: {
  onSuccess: (session: SessionResult) => void;
  onError: (message: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!CLIENT_ID) return;
    let cancelled = false;

    const init = () => {
      if (cancelled || !containerRef.current || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: async ({ credential }) => {
          if (!credential) {
            onError('Google sign-in did not return a token.');
            return;
          }
          setLoading(true);
          try {
            const session = await api<SessionResult>('/auth/google', { method: 'POST', body: { idToken: credential } });
            onSuccess(session);
          } catch (err) {
            onError(err instanceof ApiClientError ? err.message : 'Google sign-in failed.');
          } finally {
            setLoading(false);
          }
        },
      });
      containerRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(containerRef.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        width: 340,
      });
    };

    if (window.google?.accounts?.id) {
      init();
      return () => {
        cancelled = true;
      };
    }

    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', init, { once: true });
      return () => {
        cancelled = true;
      };
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.addEventListener('load', init, { once: true });
    document.head.appendChild(script);
    return () => {
      cancelled = true;
    };
  }, [onError, onSuccess]);

  if (!CLIENT_ID) return null;

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex w-full items-center gap-3 text-xs text-ink/50">
        <span className="h-px flex-1 bg-ink/10" />
        <span>or</span>
        <span className="h-px flex-1 bg-ink/10" />
      </div>
      <div ref={containerRef} aria-busy={loading} className="flex min-h-11 w-full items-center justify-center" />
    </div>
  );
}
