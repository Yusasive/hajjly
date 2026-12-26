import { cn } from '@hajjly/ui';
import { useState, type ReactNode } from 'react';
import { SeatMeter } from '@/components/brand/seat-meter';
import { ApiClientError } from '@/lib/api';
import { T } from '@/lib/prefs';

const ICONS = {
  home: 'M4 21V11c0-3 4-5.5 8-8 4 2.5 8 5 8 8v10h-6v-6h-4v6z',
  payments: 'M3 6h18v12H3zM3 10h18M7 15h3',
  documents: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6',
  trip: 'M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  messages: 'M4 5h16v11H9l-5 4z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={ICONS[name]} />
    </svg>
  );
}

export function PageHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="tp-head">
      <h1>{typeof title === 'string' ? <T>{title}</T> : title}</h1>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Panel({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('tp-card', className)}>
      {title && <h2>{typeof title === 'string' ? <T>{title}</T> : title}</h2>}
      {children}
    </section>
  );
}

export function Tag({ tone, children }: { tone?: 'good' | 'warn'; children: ReactNode }) {
  return <span className={cn('tp-tag', tone && `tp-tag-${tone}`)}>{children}</span>;
}

/** Numbered doorways. Everything before `current` is done. */
export function Steps({ items, current, label }: { items: { title: string; text?: ReactNode }[]; current: number; label: string }) {
  return (
    <ol className="tp-steps" aria-label={label}>
      {items.map((s, i) => (
        <li key={s.title} className={i < current ? 'tp-done' : undefined} aria-current={i === current ? 'step' : undefined}>
          <span className="hb-arch" aria-hidden="true">{i < current ? '✓' : i + 1}</span>
          <div>
            <strong className="font-semibold">{s.title}</strong>
            {i < current && <span className="sr-only">, done</span>}
            {s.text && <div className="tp-soft">{s.text}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Facts({ rows, total }: { rows: [string, ReactNode][]; total?: [string, ReactNode] }) {
  return (
    <dl className="tp-facts">
      {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      {total && <div className="tp-sum"><dt>{total[0]}</dt><dd>{total[1]}</dd></div>}
    </dl>
  );
}

export function SeatsTaken({ cohort }: { cohort: { capacity: number; seatsLeft: number } }) {
  return (
    <div className="flex flex-col gap-2">
      <SeatMeter capacity={cohort.capacity} seatsLeft={cohort.seatsLeft} />
      <span>{cohort.capacity - cohort.seatsLeft} of {cohort.capacity} seats taken</span>
    </div>
  );
}

/** A text button that asks once more, in place, before doing something that cannot be undone. */
export function ConfirmAction({ label, question, yes, no, onConfirm }: { label: string; question: string; yes: string; no: string; onConfirm: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) return <button type="button" className="tp-link" onClick={() => setAsking(true)}>{label}</button>;
  return (
    <div className="ui-rise flex flex-col gap-3" role="group" aria-label={label}>
      <p>{question}</p>
      <div className="tp-row">
        <button type="button" className="tp-b tp-dark" disabled={busy} onClick={() => { setBusy(true); void onConfirm().finally(() => setBusy(false)); }}>{yes}</button>
        <button type="button" className="tp-link" autoFocus onClick={() => setAsking(false)}>{no}</button>
      </div>
    </div>
  );
}

/** A row of choices where one, or several, are on. */
export function Pills<V>({ label, options, on, onPick, tight }: { label: string; options: readonly (readonly [V, string])[]; on: (v: V) => boolean; onPick: (v: V) => void; tight?: boolean }) {
  return (
    <div role="group" aria-label={label} className={cn('tp-pills', tight && 'tp-tight')}>
      {options.map(([v, text]) => <button key={text} type="button" aria-pressed={on(v)} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}

/** Says the details are made up, until an admin has put the real ones in. */
export const SampleNote = ({ show }: { show?: boolean }) =>
  show ? <p className="tp-sample"><strong className="font-semibold">Sample details.</strong> These are examples, not your real flights, hotels or phone numbers.</p> : null;

export const Loading = () => <p className="tp-soft" aria-busy="true">Loading…</p>;

export const errorText = (err: unknown, fallback = 'Something went wrong. Please try again.') => (err instanceof ApiClientError ? err.message : fallback);

/** Field messages from a rejected form, or undefined when the error is not about fields. */
export function fieldErrors(err: unknown): Record<string, string> | undefined {
  const fields = (err instanceof ApiClientError ? err.details.fields : undefined) as Record<string, string[]> | undefined;
  return fields && Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v[0]!]));
}
