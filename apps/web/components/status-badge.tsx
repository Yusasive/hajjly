import { cn } from '@hajjly/ui';

const tones: Record<string, string> = {
  DRAFT: 'bg-[#f1f4f3] text-[#55675e]',
  PENDING: 'bg-[#fff1d9] text-[#88500b]',
  OPEN: 'bg-[#e4f4ec] text-[#096348]',
  ACTIVE: 'bg-[#e4f4ec] text-[#096348]',
  FULL: 'bg-[#fff1d9] text-[#88500b]',
  CONFIRMED: 'bg-[#07644e] text-white',
  DEPARTED: 'bg-[#e4f4ec] text-[#096348]',
  COMPLETED: 'bg-[#e4f4ec] text-[#096348]',
  CANCELLED: 'bg-[#fdece9] text-[#a63d2a]',
  SUSPENDED: 'bg-[#fdece9] text-[#a63d2a]',
  HELD: 'bg-[#fff1d9] text-[#88500b]',
  PAID: 'bg-[#07644e] text-white',
  EXPIRED: 'bg-[#f1f4f3] text-[#55675e]',
  WAITLISTED: 'bg-[#fff1d9] text-[#88500b]',
  APPROVED: 'bg-[#e4f4ec] text-[#096348]',
  DECLINED: 'bg-[#fdece9] text-[#a63d2a]',
  WITHDRAWN: 'bg-[#f1f4f3] text-[#55675e]',
  TRANSFERRED: 'bg-[#e4f4ec] text-[#096348]',
  // Documents (PRD 8.2)
  UPLOADING: 'bg-[#f1f4f3] text-[#55675e]',
  RECEIVED: 'bg-[#fff1d9] text-[#88500b]',
  UNDER_REVIEW: 'bg-[#fff1d9] text-[#88500b]',
  NEEDS_FIXING: 'bg-[#fdece9] text-[#a63d2a]',
  MISSING: 'bg-[#f1f4f3] text-[#55675e]',
  // Stages (TRD 5.3) and operator decisions
  SUBMITTED: 'bg-[#f1f4f3] text-[#55675e]',
  SENT_TO_OPERATOR: 'bg-[#e4f4ec] text-[#096348]',
  VISA_PROCESSING: 'bg-[#fff1d9] text-[#88500b]',
  VISA_APPROVED: 'bg-[#e4f4ec] text-[#096348]',
  READY_TO_TRAVEL: 'bg-[#07644e] text-white',
  VISA_REFUSED: 'bg-[#fdece9] text-[#a63d2a]',
  REJECTED: 'bg-[#fdece9] text-[#a63d2a]',
  // Refunds (TRD 7.6)
  REQUESTED: 'bg-[#fff1d9] text-[#88500b]',
  PROCESSING: 'bg-[#fff1d9] text-[#88500b]',
  FAILED: 'bg-[#fdece9] text-[#a63d2a]',
  ESSENTIAL: 'bg-[#fff1d9] text-[#88500b]',
  // Support
  PENDING_TRAVELLER: 'bg-[#e4f4ec] text-[#096348]',
  REPLIED: 'bg-[#e4f4ec] text-[#096348]',
  RESOLVED: 'bg-[#f1f4f3] text-[#55675e]',
  RUNNING: 'bg-[#fff1d9] text-[#88500b]',
};

const words: Record<string, string> = { PENDING_TRAVELLER: 'Waiting on traveller', REPLIED: 'Hajjly replied', REQUESTED: 'Being reviewed', PROCESSING: 'Processing', NEEDS_FIXING: 'Needs fixing', UNDER_REVIEW: 'Under review', SENT_TO_OPERATOR: 'With operator', VISA_PROCESSING: 'Visa in progress', VISA_APPROVED: 'Visa approved', READY_TO_TRAVEL: 'Ready to travel', VISA_REFUSED: 'Visa refused' };

export function StatusBadge({ status }: { status: string }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', tones[status] ?? 'bg-[#f1f4f3] text-[#55675e]')}>{words[status] ?? status.replaceAll('_', ' ')}</span>;
}
