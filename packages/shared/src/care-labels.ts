/** Kept apart from the schemas, so pages that only need the words stay small. */
export const COMPLAINT_ABOUT = ['HAJJLY', 'OPERATOR', 'PAYMENT', 'TRAVELLER', 'ASKED_FOR_MONEY'] as const;
export type ComplaintAbout = (typeof COMPLAINT_ABOUT)[number];
export const COMPLAINT_LABELS: Record<ComplaintAbout, string> = {
  HAJJLY: 'Hajjly',
  OPERATOR: 'The operator',
  PAYMENT: 'A payment',
  TRAVELLER: 'Another traveller',
  ASKED_FOR_MONEY: 'Someone asked me for money',
};
export const COMPLAINT_WORKING_DAYS = 5;


export const URGENT_KINDS = ['ILL', 'PASSPORT', 'MISSING_PERSON', 'UNSAFE', 'OTHER'] as const;
export type UrgentKind = (typeof URGENT_KINDS)[number];
export const URGENT_LABELS: Record<UrgentKind, string> = {
  ILL: 'I’m ill or hurt',
  PASSPORT: 'I lost my passport',
  MISSING_PERSON: 'I can’t find someone',
  UNSAFE: 'I don’t feel safe',
  OTHER: 'Something else',
};
