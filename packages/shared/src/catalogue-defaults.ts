// Plain data with no Zod import, so browser code can use it without pulling in Zod.
import type { ChecklistItem, RefundRule } from './schemas/package';

/** PRD 8.1 standard Umrah checklist. Configurable per package. */
export const STANDARD_UMRAH_CHECKLIST: ChecklistItem[] = [
  { type: 'PASSPORT', label: 'International passport (data page)', required: true, notes: 'Valid at least 6 months beyond return date', kind: 'UPLOAD' },
  { type: 'PHOTO', label: 'Passport photograph', required: true, notes: 'White background, recent', kind: 'UPLOAD' },
  { type: 'YELLOW_FEVER', label: 'Yellow fever vaccination card', required: true, kind: 'UPLOAD' },
  { type: 'MENINGITIS', label: 'Meningitis (ACYW) vaccination certificate', required: true, notes: 'Required for Saudi entry', kind: 'UPLOAD' },
  { type: 'NIN', label: 'National Identification Number (NIN)', required: true, kind: 'UPLOAD' },
  { type: 'NEXT_OF_KIN', label: 'Next of kin details', required: true, kind: 'FORM' },
  { type: 'MAHRAM', label: 'Mahram or guardian documents', required: false, notes: 'Only where the operator or visa rules require it', kind: 'UPLOAD' },
];

/** PRD 7.4 proposed defaults, expressed as percentages. Operators set their own. */
export const DEFAULT_REFUND_SCHEDULE: RefundRule[] = [
  { daysBeforeDepartureMin: 61, percentOfPackage: 90, serviceFeeRefundable: true },
  { daysBeforeDepartureMin: 30, percentOfPackage: 50, serviceFeeRefundable: false },
  { daysBeforeDepartureMin: 0, percentOfPackage: 0, serviceFeeRefundable: false },
];
