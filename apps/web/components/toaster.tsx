'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast, useToast } from '@/lib/toast';

const SUCCESS_MS = 6000;

/** Errors stay until they are closed, tried again or left behind. Good news leaves by itself. */
export function Toaster() {
  const t = useToast();
  const pathname = usePathname();
  const [held, setHeld] = useState(false);

  useEffect(() => toast.dismissError(), [pathname]);
  useEffect(() => setHeld(false), [t?.id]);
  useEffect(() => {
    if (!t || t.tone === 'error' || held) return;
    const timer = setTimeout(() => toast.dismiss(t.id), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [t, held]);

  const card = t && (
    <div key={t.id} className={`ui-toast ui-toast-${t.tone}`} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <p>{t.text}</p>
      <button type="button" aria-label="Close message" onClick={() => toast.dismiss(t.id)}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  );
  // Both regions are always on the page, so screen readers hear what is put in them.
  return (
    <div className="ui-toasts">
      <div role="status">{t?.tone === 'success' && card}</div>
      <div role="alert">{t?.tone === 'error' && card}</div>
    </div>
  );
}
