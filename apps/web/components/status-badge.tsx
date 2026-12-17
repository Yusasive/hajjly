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
  // Documents (PRD 8.2)
  UPLOADING: 'bg-sand-200 text-ink/80',
  RECEIVED: 'bg-sand-200 text-ink/80',
  UNDER_REVIEW: 'bg-gold/15 text-[#7a5d22]',
  NEEDS_FIXING: 'bg-clay/10 text-clay',
  MISSING: 'bg-ink/5 text-ink/60',
  // Stages (TRD 5.3) and operator decisions
  SUBMITTED: 'bg-sand-200 text-ink/80',
  SENT_TO_OPERATOR: 'bg-pine/10 text-pine',
  VISA_PROCESSING: 'bg-gold/15 text-[#7a5d22]',
  VISA_APPROVED: 'bg-pine/10 text-pine',
  READY_TO_TRAVEL: 'bg-pine text-sand-50',
  VISA_REFUSED: 'bg-clay/10 text-clay',
  REJECTED: 'bg-clay/10 text-clay',
  // Refunds (TRD 7.6)
  REQUESTED: 'bg-sand-200 text-ink/80',
  PROCESSING: 'bg-gold/15 text-[#7a5d22]',
  FAILED: 'bg-clay/10 text-clay',
  ESSENTIAL: 'bg-gold/15 text-[#7a5d22]',
  // Support
  PENDING_TRAVELLER: 'bg-pine/10 text-pine',
  REPLIED: 'bg-pine/10 text-pine',
  RESOLVED: 'bg-ink/10 text-ink/70',
  RUNNING: 'bg-sand-200 text-ink/80',
};

const words: Record<string, string> = { PENDING_TRAVELLER: 'Waiting on traveller', REPLIED: 'Hajjly replied', REQUESTED: 'Being reviewed', PROCESSING: 'Processing', NEEDS_FIXING: 'Needs fixing', UNDER_REVIEW: 'Under review', SENT_TO_OPERATOR: 'With operator', VISA_PROCESSING: 'Visa in progress', VISA_APPROVED: 'Visa approved', READY_TO_TRAVEL: 'Ready to travel', VISA_REFUSED: 'Visa refused' };

export function StatusBadge({ status }: { status: string }) {
  return <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide', tones[status] ?? 'bg-sand-200')}>{words[status] ?? status.replaceAll('_', ' ')}</span>;
}
