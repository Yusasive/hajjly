// Notification templates (PRD 9, TRD 11). Plain data with no Zod import, so the
// web template editor can use it. Admins override the wording in the database;
// these are the defaults and the only variables a template may use.

export const CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'] as const;
export type Channel = (typeof CHANNELS)[number];
/** Channels a user may switch off. In-app notices are always on. */
export const OPTIONAL_CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP'] as const;
export type OptionalChannel = (typeof OPTIONAL_CHANNELS)[number];

export type Audience = 'TRAVELLER' | 'OPERATOR' | 'ADMIN';

export interface TemplateDefault {
  subject?: string;
  body: string;
}

export interface TemplateDefinition {
  key: string;
  audience: Audience;
  description: string;
  /** PRD 9: verification, payment, seat release and cohort cancellation ignore channel preferences. */
  essential: boolean;
  variables: readonly string[];
  channels: Partial<Record<Channel, TemplateDefault>>;
}

const T = (d: TemplateDefinition) => d;
const LINK = '{{link}}';

/**
 * WhatsApp bodies list the parameters of the Meta-approved template, separated
 * by |. Editing them changes the mapping only; the approved wording lives at Meta.
 */
export const TEMPLATES = [
  T({
    key: 'SEAT_HELD',
    audience: 'TRAVELLER',
    description: 'A seat is held for the traveller',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'bookingReference', 'amount', 'holdExpiresAt', 'link'],
    channels: {
      EMAIL: { subject: 'Your seat on {{cohortTitle}} is held', body: `Salaam {{firstName}},\n\nYour seat on {{cohortTitle}} is held until {{holdExpiresAt}}. Pay {{amount}} before then to keep it.\n\nBooking {{bookingReference}}: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: seat on {{cohortTitle}} held until {{holdExpiresAt}}. Pay {{amount}} to keep it: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}|{{holdExpiresAt}}|{{amount}}' },
      IN_APP: { subject: 'Seat held', body: 'Your seat on {{cohortTitle}} is held until {{holdExpiresAt}}. Pay {{amount}} to keep it.' },
    },
  }),
  T({
    key: 'APPLICATION_RECEIVED',
    audience: 'TRAVELLER',
    description: 'Application to a community cohort received',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: 'We received your application', body: `Salaam {{firstName}},\n\nThank you for applying to {{cohortTitle}}. We will let you know the decision soon.\n\n${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Application received', body: 'Your application to {{cohortTitle}} is being reviewed.' },
    },
  }),
  T({
    key: 'APPLICATION_APPROVED',
    audience: 'TRAVELLER',
    description: 'Application approved (a seat is held)',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'holdExpiresAt', 'link'],
    channels: {
      EMAIL: { subject: 'You are in: {{cohortTitle}}', body: `Salaam {{firstName}},\n\nYour application to {{cohortTitle}} was approved and a seat is held for you until {{holdExpiresAt}}.\n\nPay here: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: approved for {{cohortTitle}}. Seat held until {{holdExpiresAt}}: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}|{{holdExpiresAt}}' },
      IN_APP: { subject: 'Application approved', body: 'You are in. A seat on {{cohortTitle}} is held until {{holdExpiresAt}}.' },
    },
  }),
  T({
    key: 'APPLICATION_DECLINED',
    audience: 'TRAVELLER',
    description: 'Application declined, with the reason',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'reason', 'link'],
    channels: {
      EMAIL: { subject: 'About your application to {{cohortTitle}}', body: `Salaam {{firstName}},\n\nWe could not offer you a place on {{cohortTitle}}.\n\nReason: {{reason}}\n\nOther cohorts: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Application declined', body: 'We could not offer you a place on {{cohortTitle}}. Reason: {{reason}}' },
    },
  }),
  T({
    key: 'APPLICATION_WAITLISTED',
    audience: 'TRAVELLER',
    description: 'Application waitlisted',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: 'You are on the waitlist for {{cohortTitle}}', body: `Salaam {{firstName}},\n\n{{cohortTitle}} is full right now. You are on the waitlist and we will tell you if a seat opens.\n\n${LINK}\n\nHajjly` },
      IN_APP: { subject: 'On the waitlist', body: '{{cohortTitle}} is full. You are on the waitlist.' },
    },
  }),
  T({
    key: 'PAYMENT_DUE_SOON',
    audience: 'TRAVELLER',
    description: 'Hold ends in 24 or 2 hours',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'hoursLeft', 'holdExpiresAt', 'amount', 'link'],
    channels: {
      EMAIL: { subject: '{{hoursLeft}} hours left to pay for {{cohortTitle}}', body: `Salaam {{firstName}},\n\nYour seat on {{cohortTitle}} is held until {{holdExpiresAt}}. Pay {{amount}} before then or the seat goes back to the cohort.\n\n${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: {{hoursLeft}}h left to pay {{amount}} for {{cohortTitle}}: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}|{{hoursLeft}}|{{amount}}' },
      IN_APP: { subject: 'Payment due soon', body: '{{hoursLeft}} hours left to pay for {{cohortTitle}}.' },
    },
  }),
  T({
    key: 'PAYMENT_RECEIVED',
    audience: 'TRAVELLER',
    description: 'Payment received, seat confirmed',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'amount', 'bookingReference', 'link'],
    channels: {
      EMAIL: { subject: 'Payment received: {{cohortTitle}}', body: `Salaam {{firstName}},\n\nWe received {{amount}} for booking {{bookingReference}}. Your seat on {{cohortTitle}} is confirmed. Your receipt follows separately.\n\nNext, upload your documents: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: {{amount}} received. Seat on {{cohortTitle}} confirmed. Upload documents: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{amount}}|{{cohortTitle}}|{{bookingReference}}' },
      IN_APP: { subject: 'Payment received', body: 'We received {{amount}}. Your seat on {{cohortTitle}} is confirmed.' },
    },
  }),
  T({
    key: 'SEAT_RELEASED',
    audience: 'TRAVELLER',
    description: 'Hold ended unpaid and the seat was released',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: 'Your hold on {{cohortTitle}} ended', body: `Salaam {{firstName}},\n\nThe hold on your seat ran out and the seat went back to the cohort. There is no fee. If seats are left you can reserve again: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: your hold on {{cohortTitle}} ended and the seat was released. Reserve again: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}' },
      IN_APP: { subject: 'Seat released', body: 'Your hold on {{cohortTitle}} ended and the seat was released.' },
    },
  }),
  T({
    key: 'DOCUMENT_RECEIVED',
    audience: 'TRAVELLER',
    description: 'A document or form was handed in',
    essential: false,
    variables: ['firstName', 'documentLabel', 'link'],
    channels: { IN_APP: { subject: 'Document received', body: 'We received your {{documentLabel}}. We will check it shortly.' } },
  }),
  T({
    key: 'DOCUMENT_APPROVED',
    audience: 'TRAVELLER',
    description: 'A document was approved',
    essential: false,
    variables: ['firstName', 'documentLabel', 'link'],
    channels: {
      EMAIL: { subject: 'Approved: {{documentLabel}}', body: `Salaam {{firstName}},\n\nYour {{documentLabel}} is approved.\n\n${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Document approved', body: 'Your {{documentLabel}} is approved.' },
    },
  }),
  T({
    key: 'DOCUMENT_NEEDS_FIXING',
    audience: 'TRAVELLER',
    description: 'A document needs fixing, with the reason',
    essential: false,
    variables: ['firstName', 'documentLabel', 'reason', 'link'],
    channels: {
      EMAIL: { subject: 'Please fix your {{documentLabel}}', body: `Salaam {{firstName}},\n\nYour {{documentLabel}} needs fixing: {{reason}}\n\nUpload a new copy: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: your {{documentLabel}} needs fixing: {{reason}}. ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{documentLabel}}|{{reason}}' },
      IN_APP: { subject: 'Document needs fixing', body: 'Your {{documentLabel}} needs fixing: {{reason}}' },
    },
  }),
  T({
    key: 'STAGE_CHANGED',
    audience: 'TRAVELLER',
    description: 'Application stage changed',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'stageLabel', 'nextAction', 'link'],
    channels: {
      EMAIL: { subject: '{{cohortTitle}}: {{stageLabel}}', body: `Salaam {{firstName}},\n\n{{stageLabel}}. {{nextAction}}\n\n${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: {{stageLabel}}. {{nextAction}}` },
      WHATSAPP: { body: '{{firstName}}|{{stageLabel}}|{{nextAction}}' },
      IN_APP: { subject: '{{stageLabel}}', body: '{{nextAction}}' },
    },
  }),
  T({
    key: 'COHORT_CONFIRMED',
    audience: 'TRAVELLER',
    description: 'The cohort reached its minimum and is confirmed',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'departureDate', 'link'],
    channels: {
      EMAIL: { subject: '{{cohortTitle}} is confirmed', body: `Salaam {{firstName}},\n\nGood news: {{cohortTitle}} is confirmed and departs on {{departureDate}}.\n\n${LINK}\n\nHajjly` },
      SMS: { body: 'Hajjly: {{cohortTitle}} is confirmed. Departure {{departureDate}}.' },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}|{{departureDate}}' },
      IN_APP: { subject: 'Cohort confirmed', body: '{{cohortTitle}} is confirmed. Departure {{departureDate}}.' },
    },
  }),
  T({
    key: 'COHORT_CANCELLED',
    audience: 'TRAVELLER',
    description: 'The cohort was cancelled',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: '{{cohortTitle}} has been cancelled', body: `Salaam {{firstName}},\n\nWe are sorry: {{cohortTitle}} has been cancelled. If you paid, everything you paid is being refunded and you will be told when it is sent.\n\n${LINK}\n\nHajjly` },
      SMS: { body: 'Hajjly: {{cohortTitle}} is cancelled. Anything you paid is being refunded in full.' },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}' },
      IN_APP: { subject: 'Cohort cancelled', body: '{{cohortTitle}} is cancelled. Anything you paid is being refunded in full.' },
    },
  }),
  T({
    key: 'REFUND_COMPLETED',
    audience: 'TRAVELLER',
    description: 'A refund was sent',
    essential: true,
    variables: ['firstName', 'amount', 'link'],
    channels: {
      EMAIL: { subject: 'Your refund of {{amount}} has been sent', body: `Salaam {{firstName}},\n\nYour refund of {{amount}} has been sent to the card or account you paid with. Banks can take a few working days to show it.\n\n${LINK}\n\nHajjly` },
      SMS: { body: 'Hajjly: refund of {{amount}} sent. Banks can take a few working days to show it.' },
      WHATSAPP: { body: '{{firstName}}|{{amount}}' },
      IN_APP: { subject: 'Refund sent', body: 'Your refund of {{amount}} has been sent.' },
    },
  }),
  T({
    key: 'SUPPORT_REPLY',
    audience: 'TRAVELLER',
    description: 'Hajjly replied to a support request',
    essential: false,
    variables: ['firstName', 'subject', 'link'],
    channels: {
      EMAIL: { subject: 'Re: {{subject}}', body: `Salaam {{firstName}},\n\nHajjly replied to your request "{{subject}}". Read and answer it here: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly replied to "{{subject}}": ${LINK}` },
      IN_APP: { subject: 'Reply from Hajjly', body: 'We replied to "{{subject}}".' },
    },
  }),
  T({
    key: 'OPERATOR_NEW_BOOKING',
    audience: 'OPERATOR',
    description: 'A traveller paid for a seat in one of your cohorts',
    essential: false,
    variables: ['firstName', 'travellerName', 'cohortTitle', 'bookingReference', 'amount', 'link'],
    channels: {
      EMAIL: { subject: 'New paid booking: {{cohortTitle}}', body: `Hello {{firstName}},\n\n{{travellerName}} paid {{amount}} for {{cohortTitle}} (booking {{bookingReference}}).\n\n${LINK}\n\nHajjly` },
      IN_APP: { subject: 'New paid booking', body: '{{travellerName}} paid for {{cohortTitle}}.' },
    },
  }),
  T({
    key: 'OPERATOR_DOCUMENT_UPLOADED',
    audience: 'OPERATOR',
    description: 'A traveller in your cohort handed in a document',
    essential: false,
    variables: ['firstName', 'travellerName', 'documentLabel', 'cohortTitle', 'link'],
    channels: { IN_APP: { subject: 'Document uploaded', body: '{{travellerName}} handed in their {{documentLabel}} for {{cohortTitle}}.' } },
  }),
  T({
    key: 'ADMIN_REFUND_FAILED',
    audience: 'ADMIN',
    description: 'A refund failed and needs an admin (AC8)',
    essential: true,
    variables: ['firstName', 'amount', 'travellerName', 'bookingReference', 'link'],
    channels: {
      EMAIL: { subject: 'Refund failed: {{bookingReference}}', body: `A refund of {{amount}} to {{travellerName}} (booking {{bookingReference}}) failed and needs an admin.\n\n${LINK}` },
      IN_APP: { subject: 'Refund failed', body: 'Refund of {{amount}} to {{travellerName}} failed. Retry or contact them.' },
    },
  }),
  T({
    key: 'ADMIN_REFUND_TO_APPROVE',
    audience: 'ADMIN',
    description: 'A refund is waiting for approval',
    essential: false,
    variables: ['firstName', 'amount', 'travellerName', 'bookingReference', 'link'],
    channels: { IN_APP: { subject: 'Refund to approve', body: 'Refund of {{amount}} to {{travellerName}} ({{bookingReference}}) is waiting for approval.' } },
  }),
] as const satisfies readonly TemplateDefinition[];

export type TemplateKey = (typeof TEMPLATES)[number]['key'];

export function templateDefinition(key: string): TemplateDefinition | undefined {
  return (TEMPLATES as readonly TemplateDefinition[]).find((t) => t.key === key);
}

/** {{name}} placeholders in a template text. */
export function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g)].map((m) => m[1]!);
}

/** Variables used but not allowed for this template (template editor check). */
export function unknownVariables(def: TemplateDefinition, text: string): string[] {
  return [...new Set(placeholders(text).filter((v) => !def.variables.includes(v)))];
}

/** Fills {{name}} placeholders. Missing values render as empty text. No logic, no helpers. */
export function renderTemplate(text: string, vars: Record<string, string | number | null | undefined>): string {
  return text.replace(/\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g, (_m, name: string) => {
    // Own properties only: "{{constructor}}" must not reach Object.prototype.
    const v = Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : undefined;
    return v === null || v === undefined ? '' : String(v);
  });
}

/** Sample values for template previews. */
export const SAMPLE_VARIABLES: Record<string, string> = {
  firstName: 'Aisha',
  cohortTitle: 'Tech Professionals Umrah, March 2027',
  bookingReference: 'HJL-2027-000123',
  amount: '₦4,250,000',
  holdExpiresAt: 'Fri 12 Feb, 18:00',
  hoursLeft: '24',
  documentLabel: 'International passport',
  reason: 'The photo page is cut off at the bottom',
  stageLabel: 'Visa approved',
  nextAction: 'Your operator will confirm travel details.',
  departureDate: 'Mon 1 Mar 2027',
  travellerName: 'Aisha Bello',
  subject: 'Change my room type',
  link: 'https://hajjly.com/bookings/…',
};
