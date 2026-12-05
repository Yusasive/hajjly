import { cn } from '@hajjly/ui';

const tones: Record<string, string> = {
  DRAFT: 'bg-sand-200 text-ink/80',
  PENDING: 'bg-sand-200 text-ink/80',
  OPEN: 'bg-pine/10 text-pine',
  ACTIVE: 'bg-pine/10 text-pine',
  FULL: 'bg-gold/15 text-[#7a5d22]',
  CONFIRMED: 'bg-pine text-sand-50',
  DEPARTED: 'bg-ink/10 text-ink',
  COMPLETED: 'bg-ink/10 text-ink',
  CANCELLED: 'bg-clay/10 text-clay',
  SUSPENDED: 'bg-clay/10 text-clay',
  HELD: 'bg-gold/15 text-[#7a5d22]',
  PAID: 'bg-pine text-sand-50',
  EXPIRED: 'bg-ink/10 text-ink/70',
  WAITLISTED: 'bg-sand-200 text-ink/80',
  APPROVED: 'bg-pine/10 text-pine',
  DECLINED: 'bg-clay/10 text-clay',
  WITHDRAWN: 'bg-ink/10 text-ink/70',
  TRANSFERRED: 'bg-ink/10 text-ink',
};

export function StatusBadge({ status }: { status: string }) {
  return <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide', tones[status] ?? 'bg-sand-200')}>{status.replace('_', ' ')}</span>;
}
