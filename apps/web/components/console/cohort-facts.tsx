import type { CohortAdminView } from '@hajjly/shared';
import { StatusBadge } from '@/components/status-badge';
import { communityLabel, formatDate, formatDateTime, money } from '@/lib/format';

/** Read-only summary used by both consoles. */
export function CohortFacts({ cohort }: { cohort: CohortAdminView }) {
  const rows: [string, React.ReactNode][] = [
    ['Status', <StatusBadge key="s" status={cohort.status} />],
    ['Package', `${cohort.packageName} · ${cohort.operatorName}`],
    ['Community', communityLabel(cohort.communityTag)],
    ['Joining', cohort.access === 'APPLICATION' ? 'Application' : 'Reserve straight away'],
    ['Batch', cohort.batch?.name ?? 'None'],
    ['Dates', `${formatDate(cohort.departureDate)} to ${formatDate(cohort.returnDate)}`],
    ['Seats', `${cohort.seatsTaken} taken, ${cohort.seatsPaid} paid, of ${cohort.capacity} (minimum ${cohort.minimumSize})`],
    ['Price', `${money(cohort.price.packagePrice)} + ${money(cohort.price.serviceFee)} fee = ${money(cohort.price.total)}`],
    ['Payment deadline', formatDateTime(cohort.paymentDeadline)],
    ...(cohort.applicationDeadline ? [['Application deadline', formatDateTime(cohort.applicationDeadline)] as [string, string]] : []),
    ['Seat hold', `${cohort.holdHours} hours`],
    ['Group invite link', cohort.hasGroupInvite ? 'Set (shown to paid travellers only)' : 'Not set'],
  ];
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-2xl border border-ink/10 bg-white p-6 text-sm sm:grid-cols-[180px_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink/60">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Blockers({ blockers }: { blockers: string[] }) {
  if (!blockers.length) return null;
  return (
    <div className="rounded-2xl bg-gold/10 p-5 text-sm">
      <p className="font-semibold">Before this can be published:</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
    </div>
  );
}
