import type { ReactNode } from 'react';
import { cn } from './cn';

/** Inline message. Errors are announced to screen readers. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-xl px-4 py-3 text-sm',
        tone === 'error' && 'bg-clay/10 text-clay',
        tone === 'success' && 'bg-pine/10 text-pine',
        tone === 'info' && 'bg-sand-100 text-ink/80',
      )}
    >
      {children}
    </div>
  );
}
