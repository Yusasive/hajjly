import type { ReactNode } from 'react';
import { cn } from './cn';

/** Inline message. Errors are announced to screen readers. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'ui-notice rounded-xl border px-4 py-3 text-sm',
        tone === 'error' && 'border-[#f5c6c4] bg-[#fff5f5] text-[#a32620]',
        tone === 'success' && 'border-[#c8e6d6] bg-[#eef9f2] text-[#0d6b47]',
        tone === 'info' && 'border-[#e4ebe6] bg-[#f7faf8] text-[#2c4338]',
      )}
    >
      {children}
    </div>
  );
}
