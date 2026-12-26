import type { ReactNode } from 'react';
import { SiteFooter } from './footer';
import { Reveal } from './reveal';

/**
 * Puts a page in the public brand (.hb, see brand.css). Pages render this themselves: wrapping
 * {children} in an element inside the client-side root shell causes intermittent hydration errors.
 */
export function PublicPage({ footer = true, children }: { footer?: boolean; children: ReactNode }) {
  return (
    <div className="hb">
      {children}
      {footer && <SiteFooter />}
      <Reveal />
    </div>
  );
}
