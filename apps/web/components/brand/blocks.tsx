import type { ReactNode } from 'react';

export function PageHero({ title, children, image, alt, position }: { title: string; children: ReactNode; image: string; alt: string; position?: string }) {
  return (
    <section className="hb-harbour">
      <div className="hb-in hb-hero">
        <div className="hb-hero-copy">
          <h1 className="hb-h1">{title}</h1>
          <p className="hb-lede">{children}</p>
        </div>
        <div className="hb-hero-art">
          <img className="hb-photo hb-arch" src={image} alt={alt} style={{ aspectRatio: '1 / 1.05', objectPosition: position }} />
        </div>
      </div>
    </section>
  );
}

export function CheckItem({ children }: { children: ReactNode }) {
  return (
    <li>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
      <span>{children}</span>
    </li>
  );
}

export function Question({ q, open, children }: { q: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open}>
      <summary>
        {q}
        <span aria-hidden="true">+</span>
      </summary>
      <p>{children}</p>
    </details>
  );
}

/** The usual terms (PRD 7.4). Each package carries its own schedule, shown before payment. */
const USUAL_TERMS = [
  ['The cohort is cancelled or doesn’t fill', 'The full price of your seat back, or a free move to another cohort'],
  ['You cancel more than 60 days before', 'Package price less the operator’s stated costs. Our fee is refunded.'],
  ['You cancel 30 to 60 days before', 'Follows the operator’s terms. Our fee is not refunded.'],
  ['You cancel less than 30 days before', 'Follows the operator’s terms, which may mean no refund'],
  ['Your visa is refused', 'Package price less what the operator has already spent'],
] as const;

export function UsualRefundTerms() {
  return (
    <dl className="hb-terms">
      {USUAL_TERMS.map(([when, what]) => (
        <div key={when}>
          <dt>{when}</dt>
          <dd>{what}</dd>
        </div>
      ))}
    </dl>
  );
}
