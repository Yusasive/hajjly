'use client';

import { useState, type CSSProperties } from 'react';
import { usePrefs } from '@/lib/prefs';

/** A photo, unless they asked us to use less data. Then nothing is downloaded until they ask for it. */
export function Photo({ src, alt, className, style }: { src: string; alt: string; className?: string; style?: CSSProperties }) {
  const { lessData } = usePrefs();
  const [show, setShow] = useState(false);
  if (lessData && !show) {
    return (
      <div className={`tp-nophoto ${className ?? ''}`}>
        <span>Photo hidden.</span>
        <button type="button" className="tp-link" onClick={() => setShow(true)}>Show photo</button>
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={src} alt={alt} style={style} loading="lazy" />;
}
