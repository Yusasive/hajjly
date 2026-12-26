'use client';

import { useEffect } from 'react';

/** Blocks that rise in as they scroll into view. A block inside another one moves with it. */
const BLOCKS = '.hb-head, .hb-auto > *, .hb-cards > *, .hb-cities > *, .hb-two > :not(:has(> section)), .hb-two section, .hb-faq, .hb-terms';

/**
 * Content is never hidden up front: a block that starts below the screen is animated at the
 * moment it arrives. If this script does not run, the page is simply still.
 */
export function Reveal() {
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const waiting = new WeakSet<Element>();
    const observer = new IntersectionObserver((entries) => {
      let order = 0;
      for (const { target, isIntersecting, boundingClientRect } of entries) {
        if (!isIntersecting) {
          // Below the screen: wait for it. Above it (restored scroll, #links): leave it alone.
          if (boundingClientRect.top > 0) waiting.add(target);
          else observer.unobserve(target);
          continue;
        }
        observer.unobserve(target);
        if (!waiting.has(target)) continue; // already on screen when the page opened
        target.animate([{ opacity: 0, translate: '0 28px' }, {}], {
          duration: 650,
          delay: Math.min(order++, 4) * 80,
          easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)',
          fill: 'backwards',
        });
      }
    });
    for (const el of document.querySelectorAll(BLOCKS)) {
      if (!el.parentElement?.closest(BLOCKS)) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);
  return null;
}
