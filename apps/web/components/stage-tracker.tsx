import { STAGE_LABELS, TRACKER_STEPS, type Stage, type StageStep } from '@hajjly/shared';
import { cn } from '@hajjly/ui';
import { formatDateTime } from '@/lib/format';

/** T-09: where the application is, as numbered steps. A refused visa replaces the last steps. */
export function StageTracker({ stage, history }: { stage: Stage | null; history: StageStep[] }) {
  const steps: Stage[] = stage === 'VISA_REFUSED' ? [...TRACKER_STEPS.slice(0, 4), 'VISA_REFUSED'] : [...TRACKER_STEPS];
  const reached = stage ? steps.indexOf(stage) : -1;
  const at = new Map(history.map((h) => [h.stage, h.at]));
  return (
    <ol className="flex flex-col gap-3" aria-label="Application progress">
      {steps.map((s, i) => {
        const done = i <= reached;
        const current = i === reached;
        return (
          <li key={s} className="flex items-start gap-3" aria-current={current ? 'step' : undefined}>
            <span
              className={cn(
                'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                done ? (s === 'VISA_REFUSED' ? 'bg-clay text-sand-50' : 'bg-pine text-sand-50') : 'border border-ink/20 text-ink/50',
              )}
              aria-hidden
            >
              {done ? '✓' : i + 1}
            </span>
            <div className={cn(!done && 'text-ink/50')}>
              <p className={cn(current && 'font-semibold')}>{STAGE_LABELS[s]}</p>
              {at.get(s) && <p className="text-xs text-ink/60">{formatDateTime(at.get(s)!)}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
