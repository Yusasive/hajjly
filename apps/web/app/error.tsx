'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { PublicPage } from '@/components/brand/public-page';
import { captureClientException } from '../lib/error-reporter';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    captureClientException(error);
  }, [error]);

  return (
    <PublicPage footer={false}>
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
        <span className="rounded-full bg-[#fff1d9] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#88500b]">
          Something went wrong
        </span>
        <h1 className="mt-4 text-4xl text-ink">We hit an unexpected error.</h1>
        <p className="mt-3 text-sm text-ink/70">
          Your booking and payment records are safe. Try reloading this view, or head back to the home page.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-11 items-center rounded-lg bg-pine px-5 text-sm font-bold text-white hover:bg-pine-700"
          >
            Try again
          </button>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center rounded-lg border border-ink/20 bg-white px-5 text-sm font-bold text-ink hover:bg-sand-100"
          >
            Go home
          </Link>
        </div>
      </div>
    </PublicPage>
  );
}
