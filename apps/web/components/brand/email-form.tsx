'use client';

import type { FormEvent, ReactNode } from 'react';
import { mailto } from '@/lib/site';

/**
 * Public contact forms have no API endpoint, so submitting opens a ready-written email
 * in the visitor's own mail app. Every named field becomes a "Label: value" line.
 */
export function EmailForm({ subject, submitLabel, className, children }: { subject: string; submitLabel: string; className?: string; children: ReactNode }) {
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const lines = [...new FormData(e.currentTarget).entries()].filter(([, v]) => String(v).trim()).map(([k, v]) => `${k}: ${String(v).trim()}`);
    window.location.href = mailto(subject, lines.join('\r\n'));
  };
  return (
    <form onSubmit={submit} className={className}>
      {children}
      <button type="submit" className="hb-btn hb-btn-lg col-span-full">
        {submitLabel}
      </button>
      <p className="hb-soft col-span-full text-base">This opens your email app with the message ready to send.</p>
    </form>
  );
}
