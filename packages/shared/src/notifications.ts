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
  /** Meta-approved WhatsApp template to use when it is not the key itself. */
  whatsappTemplate?: string;
  channels: Partial<Record<Channel, TemplateDefault>>;
}

const T = (d: TemplateDefinition) => d;
const LINK = '{{link}}';

/**
 * WhatsApp bodies list the parameters of the Meta-approved template, separated
 * by |. Editing them changes the mapping only; the approved wording lives at Meta.
 *
 * In emails, a paragraph "Label: {{link}}" becomes the button (see the API's notification-email.ts).
 */
export const TEMPLATES = [
  T({
    key: 'SEAT_HELD',
    audience: 'TRAVELLER',
    description: 'A seat is held for the traveller',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'bookingReference', 'amount', 'holdExpiresAt', 'travelDates', 'operatorName', 'packagePrice', 'serviceFee', 'link'],
    channels: {
      EMAIL: { subject: 'Your seat on {{cohortTitle}} is held', body: `Assalamu alaikum {{firstName}}, there’s a place for you in {{cohortTitle}}. Pay {{amount}} by {{holdExpiresAt}} to make it yours.\n\nPay for my seat: ${LINK}\n\nYou’ll see the full terms before you pay. If you don’t pay in time there’s no fee, we simply release the seat. Changed your mind? Let your seat go: ${LINK}` },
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
      EMAIL: { subject: 'We received your application', body: `Assalamu alaikum {{firstName}},\n\nThank you for applying to {{cohortTitle}}. We will let you know the decision soon.\n\nSee my application: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Application received', body: 'Your application to {{cohortTitle}} is being reviewed.' },
    },
  }),
  T({
    key: 'APPLICATION_APPROVED',
    audience: 'TRAVELLER',
    description: 'Application approved (a seat is held)',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'amount', 'holdExpiresAt', 'travelDates', 'operatorName', 'packagePrice', 'serviceFee', 'link'],
    channels: {
      EMAIL: { subject: 'You are in: {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nYour application to {{cohortTitle}} was approved and a seat is held for you until {{holdExpiresAt}}.\n\nPay for my seat: ${LINK}\n\nYou’ll see the full terms before you pay. If you don’t pay in time there’s no fee, we simply release the seat.` },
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
      EMAIL: { subject: 'About your application to {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nWe could not offer you a place on {{cohortTitle}}.\n\nReason: {{reason}}\n\nSee other cohorts: ${LINK}\n\nHajjly` },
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
      EMAIL: { subject: 'You are on the waitlist for {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\n{{cohortTitle}} is full right now. You are on the waitlist and we will tell you if a seat opens.\n\nSee my application: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'On the waitlist', body: '{{cohortTitle}} is full. You are on the waitlist.' },
    },
  }),
  T({
    key: 'PAYMENT_DUE_SOON',
    audience: 'TRAVELLER',
    description: 'Hold ends in 24 or 2 hours',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'hoursLeft', 'amount', 'holdExpiresAt', 'travelDates', 'operatorName', 'packagePrice', 'serviceFee', 'link'],
    channels: {
      EMAIL: { subject: '{{hoursLeft}} hours left to pay for {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nYour seat on {{cohortTitle}} is held until {{holdExpiresAt}}. Pay {{amount}} before then or the seat goes back to the cohort. There is no fee if you let it go.\n\nPay for my seat: ${LINK}\n\nHajjly` },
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
      EMAIL: { subject: 'Payment received: {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nWe received {{amount}} for booking {{bookingReference}}. Your seat on {{cohortTitle}} is confirmed. Your receipt follows separately.\n\nUpload my documents: ${LINK}\n\nOnly upload documents inside Hajjly, never by email or WhatsApp.` },
      SMS: { body: `Hajjly: {{amount}} received. Seat on {{cohortTitle}} confirmed. Upload documents: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{amount}}|{{cohortTitle}}|{{bookingReference}}' },
      IN_APP: { subject: 'Payment received', body: 'We received {{amount}}. Your seat on {{cohortTitle}} is confirmed.' },
    },
  }),
  T({
    key: 'INSTALMENT_RECEIVED',
    audience: 'TRAVELLER',
    description: 'A later payment on the plan was received',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'amount', 'bookingReference', 'nextStep', 'link'],
    channels: {
      EMAIL: { subject: 'Payment received: {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nWe received {{amount}} for booking {{bookingReference}}. {{nextStep}} Your receipt follows separately.\n\nSee my payments: ${LINK}` },
      SMS: { body: 'Hajjly: {{amount}} received for {{cohortTitle}}. {{nextStep}}' },
      WHATSAPP: { body: '{{firstName}}|{{amount}}|{{cohortTitle}}|{{nextStep}}' },
      IN_APP: { subject: 'Payment received', body: 'We received {{amount}}. {{nextStep}}' },
    },
  }),
  T({
    key: 'INSTALMENT_DUE',
    audience: 'TRAVELLER',
    description: 'A payment on the plan is due in 7, 3 or 1 days',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'amount', 'dueDate', 'dueIn', 'link'],
    channels: {
      EMAIL: { subject: '{{amount}} is due {{dueIn}}', body: `Assalamu alaikum {{firstName}},\n\nYour next payment for {{cohortTitle}}, {{amount}}, is due {{dueIn}}, on {{dueDate}}.\n\nPay now: ${LINK}\n\nIf you miss it, your seat moves to the next batch. If something serious has come up, ask us for more time from your Payments page before that date.` },
      SMS: { body: `Hajjly: {{amount}} for {{cohortTitle}} is due {{dueIn}} ({{dueDate}}). Pay: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}|{{amount}}|{{dueDate}}' },
      IN_APP: { subject: 'Payment due {{dueIn}}', body: '{{amount}} for {{cohortTitle}} is due on {{dueDate}}.' },
    },
  }),
  T({
    key: 'SEAT_MOVED',
    audience: 'TRAVELLER',
    description: 'A payment was missed and the seat moved to the next batch',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'fromTitle', 'missedDate', 'travelDates', 'link'],
    channels: {
      EMAIL: { subject: 'Your seat moved to {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nYour {{missedDate}} payment didn’t come through, so your place in {{fromTitle}} has gone to someone else. You now have a seat in {{cohortTitle}}, {{travelDates}}, and everything you’ve paid moved with you.\n\nSee my new dates: ${LINK}\n\nPlease confirm your new payment dates, or choose another trip.` },
      SMS: { body: `Hajjly: a payment was missed, so your seat moved to {{cohortTitle}}. All you paid moved too. Confirm your dates: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{fromTitle}}|{{cohortTitle}}' },
      IN_APP: { subject: 'Your seat moved', body: 'Your seat is now in {{cohortTitle}}. Everything you paid moved with you. Confirm your new dates.' },
    },
  }),
  T({
    key: 'CHOOSE_NEXT_TRIP',
    audience: 'TRAVELLER',
    description: 'A payment was missed and the next batch is full',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'missedDate', 'amount', 'link'],
    channels: {
      EMAIL: { subject: 'Choose your next trip', body: `Assalamu alaikum {{firstName}},\n\nYour {{missedDate}} payment didn’t come through, so your place in {{cohortTitle}} has gone to someone else, and there is no seat in the next batch. The {{amount}} you’ve paid goes towards the trip you pick.\n\nChoose my trip: ${LINK}\n\nIf nothing suits you, you can ask for a refund there under the terms you accepted.` },
      SMS: { body: `Hajjly: a payment was missed and the next batch is full. Choose another trip, all you paid goes towards it: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}|{{amount}}' },
      IN_APP: { subject: 'Choose your next trip', body: 'The {{amount}} you’ve paid goes towards the trip you pick.' },
    },
  }),
  T({
    key: 'COHORT_CHOICE',
    audience: 'TRAVELLER',
    description: 'A cohort was cancelled: move for free or take a refund',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'amount', 'chooseBy', 'link'],
    channels: {
      EMAIL: { subject: '{{cohortTitle}} isn’t going ahead', body: `Assalamu alaikum {{firstName}},\n\nWe’re sorry, {{cohortTitle}} isn’t going ahead. The {{amount}} you’ve paid is safe, and what happens next is up to you: move to another trip for free, or take a full refund.\n\nChoose what’s next: ${LINK}\n\nPlease choose by {{chooseBy}}. If we don’t hear from you, we’ll start your refund.` },
      SMS: { body: `Hajjly: {{cohortTitle}} isn’t going ahead. Move for free or take a full refund, by {{chooseBy}}: ${LINK}` },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}|{{chooseBy}}' },
      IN_APP: { subject: 'Your trip isn’t going ahead', body: 'Move to another trip for free or take a full refund. Choose by {{chooseBy}}.' },
    },
  }),
  T({
    key: 'FAMILY_SEAT_MOVED',
    audience: 'TRAVELLER',
    description: 'One seat in a family moved, and the family asked to be told',
    essential: true,
    variables: ['firstName', 'memberName', 'cohortTitle', 'fromTitle', 'link'],
    channels: {
      EMAIL: { subject: '{{memberName}}’s seat moved to {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nA payment for {{memberName}} was missed, so their seat moved from {{fromTitle}} to {{cohortTitle}}. Nobody else’s seat has changed.\n\nIf you want to stay together, you can move the other seats too, while there’s room.\n\nSee my family: ${LINK}` },
      SMS: { body: `Hajjly: {{memberName}}’s seat moved to {{cohortTitle}}. To stay together, move the others too: ${LINK}` },
      IN_APP: { subject: '{{memberName}}’s seat moved', body: 'It is now in {{cohortTitle}}. You can move your family’s other seats too.' },
    },
  }),
  T({
    key: 'LINK_PAID',
    audience: 'TRAVELLER',
    description: 'Someone paid through a payment link',
    essential: false,
    variables: ['firstName', 'payerName', 'amount', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: '{{payerName}} paid {{amount}} for you', body: `Assalamu alaikum {{firstName}},\n\n{{payerName}} paid {{amount}} towards your seat in {{cohortTitle}}. Their receipt went to them.\n\nSee my payments: ${LINK}` },
      IN_APP: { subject: '{{payerName}} paid for you', body: '{{amount}} went towards your seat in {{cohortTitle}}.' },
    },
  }),
  T({
    key: 'NEEDS_REPLY',
    audience: 'TRAVELLER',
    description: 'The operator answered a support or room request',
    essential: false,
    variables: ['firstName', 'operatorName', 'link'],
    channels: {
      EMAIL: { subject: '{{operatorName}} replied about your support and room', body: `Assalamu alaikum {{firstName}},\n\n{{operatorName}} replied about your support and room. For your privacy, the reply is only in Hajjly.\n\nRead the reply: ${LINK}` },
      IN_APP: { subject: 'A reply about your support and room', body: '{{operatorName}} told you what they’ve arranged.' },
    },
  }),
  T({
    key: 'OPERATOR_NEEDS',
    audience: 'OPERATOR',
    description: 'A traveller asked for support or a room',
    essential: false,
    variables: ['firstName', 'travellerName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: '{{travellerName}} told you what they need', body: `Hello {{firstName}},\n\n{{travellerName}} ({{cohortTitle}}) saved what they need for the trip.\n\nRead and reply: ${LINK}` },
      IN_APP: { subject: 'Support and room request', body: '{{travellerName}} saved what they need for {{cohortTitle}}.' },
    },
  }),
  T({
    key: 'OPERATOR_VISA_RETRY',
    audience: 'OPERATOR',
    description: 'A traveller with a refused visa wants to try again',
    essential: false,
    variables: ['firstName', 'travellerName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: '{{travellerName}} wants to try the visa again', body: `Hello {{firstName}},\n\n{{travellerName}} ({{cohortTitle}}) is sending new papers so you can apply again. Hajjly will check them first.\n\nOpen the booking: ${LINK}` },
      IN_APP: { subject: 'Trying the visa again', body: '{{travellerName}} is sending new papers for {{cohortTitle}}.' },
    },
  }),
  T({
    key: 'MORE_TIME_APPROVED',
    audience: 'TRAVELLER',
    description: 'A request for more time to pay was accepted',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'amount', 'dueDate', 'link'],
    channels: {
      EMAIL: { subject: 'You have until {{dueDate}} to pay', body: `Assalamu alaikum {{firstName}},\n\nWe can give you more time. Your {{amount}} payment for {{cohortTitle}} is now due on {{dueDate}}.\n\nSee my payments: ${LINK}` },
      SMS: { body: 'Hajjly: you have more time. {{amount}} for {{cohortTitle}} is now due on {{dueDate}}.' },
      IN_APP: { subject: 'You have more time', body: '{{amount}} is now due on {{dueDate}}.' },
    },
  }),
  T({
    key: 'MORE_TIME_DECLINED',
    audience: 'TRAVELLER',
    description: 'A request for more time to pay was turned down',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'amount', 'dueDate', 'reason', 'link'],
    channels: {
      EMAIL: { subject: 'Your payment is still due on {{dueDate}}', body: `Assalamu alaikum {{firstName}},\n\nWe’re sorry, we can’t move this payment. {{amount}} for {{cohortTitle}} is still due on {{dueDate}}.\n\nWhy: {{reason}}\n\nPay now: ${LINK}` },
      SMS: { body: `Hajjly: we can’t give more time. {{amount}} for {{cohortTitle}} is still due on {{dueDate}}: ${LINK}` },
      IN_APP: { subject: 'Payment date not changed', body: '{{amount}} is still due on {{dueDate}}. {{reason}}' },
    },
  }),
  T({
    key: 'SEAT_RELEASED',
    audience: 'TRAVELLER',
    description: 'Hold ended unpaid and the seat was released',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: 'Your hold on {{cohortTitle}} ended', body: `Assalamu alaikum {{firstName}},\n\nThe hold on your seat ran out and the seat went back to the cohort. There is no fee. If seats are left you can reserve again.\n\nReserve again: ${LINK}\n\nHajjly` },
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
      EMAIL: { subject: 'Approved: {{documentLabel}}', body: `Assalamu alaikum {{firstName}},\n\nYour {{documentLabel}} is approved.\n\nSee my documents: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Document approved', body: 'Your {{documentLabel}} is approved.' },
    },
  }),
  T({
    key: 'DOCUMENT_NEEDS_FIXING',
    audience: 'TRAVELLER',
    description: 'A document needs fixing, with the reason',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'documentLabel', 'reason', 'photoTip', 'link'],
    channels: {
      EMAIL: { subject: 'Please fix your {{documentLabel}}', body: `Assalamu alaikum {{firstName}}, we’ve checked your papers for {{cohortTitle}}, and there is one thing to fix: your {{documentLabel}}.\n\nWhat went wrong: {{reason}}\n\n{{photoTip}}\n\nFix it in Hajjly: ${LINK}\n\nPlease send it as soon as you can so your visa application stays on time. Only upload documents inside Hajjly, never by email or WhatsApp.` },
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
      EMAIL: { subject: '{{cohortTitle}}: {{stageLabel}}', body: `Assalamu alaikum {{firstName}},\n\n{{stageLabel}}. {{nextAction}}\n\nSee my journey: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: {{stageLabel}}. {{nextAction}}` },
      WHATSAPP: { body: '{{firstName}}|{{stageLabel}}|{{nextAction}}' },
      IN_APP: { subject: '{{stageLabel}}', body: '{{nextAction}}' },
    },
  }),
  T({
    key: 'VISA_APPROVED',
    audience: 'TRAVELLER',
    description: 'The visa was approved',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'departureDate', 'stageLabel', 'nextAction', 'tripAction', 'link'],
    whatsappTemplate: 'stage_changed',
    channels: {
      EMAIL: { subject: 'Alhamdulillah, your visa is approved', body: `{{firstName}}, you’re going. You fly with {{cohortTitle}} on {{departureDate}}.\n\n{{tripAction}}: ${LINK}\n\nYour group chat, itinerary and trip details are all in Hajjly, whenever you need them.` },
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
      EMAIL: { subject: '{{cohortTitle}} is confirmed', body: `Assalamu alaikum {{firstName}},\n\nGood news: {{cohortTitle}} is confirmed and departs on {{departureDate}}.\n\nSee my trip: ${LINK}\n\nHajjly` },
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
      EMAIL: { subject: '{{cohortTitle}} has been cancelled', body: `Assalamu alaikum {{firstName}},\n\nWe are sorry: {{cohortTitle}} has been cancelled. You haven’t been charged, and there is nothing you need to do.\n\nSee my booking: ${LINK}\n\nHajjly` },
      SMS: { body: 'Hajjly: {{cohortTitle}} is cancelled. You haven’t been charged.' },
      WHATSAPP: { body: '{{firstName}}|{{cohortTitle}}' },
      IN_APP: { subject: 'Cohort cancelled', body: '{{cohortTitle}} is cancelled. You haven’t been charged.' },
    },
  }),
  T({
    key: 'REFUND_COMPLETED',
    audience: 'TRAVELLER',
    description: 'A refund was sent',
    essential: true,
    variables: ['firstName', 'amount', 'link'],
    channels: {
      EMAIL: { subject: 'Your refund of {{amount}} has been sent', body: `Assalamu alaikum {{firstName}},\n\nYour refund of {{amount}} has been sent to the card or account you paid with. Banks can take a few working days to show it.\n\nSee my booking: ${LINK}\n\nHajjly` },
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
      EMAIL: { subject: 'Re: {{subject}}', body: `Assalamu alaikum {{firstName}},\n\nHajjly replied to your request "{{subject}}".\n\nRead and reply: ${LINK}\n\nHajjly` },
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
      EMAIL: { subject: 'New paid booking: {{cohortTitle}}', body: `Hello {{firstName}},\n\n{{travellerName}} paid {{amount}} for {{cohortTitle}} (booking {{bookingReference}}).\n\nOpen the booking: ${LINK}\n\nHajjly` },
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
    key: 'OPERATOR_BOOKING_MOVED',
    audience: 'OPERATOR',
    description: 'A traveller moved into or out of one of your cohorts',
    essential: false,
    variables: ['firstName', 'travellerName', 'cohortTitle', 'moveText', 'link'],
    channels: {
      EMAIL: { subject: '{{travellerName}} {{moveText}} {{cohortTitle}}', body: `Hello {{firstName}},\n\n{{travellerName}} {{moveText}} {{cohortTitle}}. The rest of their payments follow their new batch.\n\nOpen the operator portal: ${LINK}` },
      IN_APP: { subject: 'A traveller moved', body: '{{travellerName}} {{moveText}} {{cohortTitle}}.' },
    },
  }),
  T({
    key: 'ADMIN_MOVE_TO_SETTLE',
    audience: 'ADMIN',
    description: 'A traveller moved to another operator, who has not received what was already paid',
    essential: true,
    variables: ['firstName', 'travellerName', 'bookingReference', 'amount', 'fromOperator', 'toOperator', 'link'],
    channels: {
      EMAIL: { subject: 'Settle a move: {{bookingReference}}', body: `{{travellerName}} moved from {{fromOperator}} to {{toOperator}}. {{amount}} already paid went to {{fromOperator}}, so the two operators need to settle it between them.\n\nOpen the booking: ${LINK}` },
      IN_APP: { subject: 'Move between operators', body: '{{amount}} paid to {{fromOperator}} needs to reach {{toOperator}} for {{travellerName}}.' },
    },
  }),
  T({
    key: 'ADMIN_TIME_REQUEST',
    audience: 'ADMIN',
    description: 'A traveller asked for more time to pay',
    essential: false,
    variables: ['firstName', 'travellerName', 'bookingReference', 'amount', 'dueDate', 'link'],
    channels: {
      EMAIL: { subject: '{{travellerName}} asked for more time', body: `{{travellerName}} (booking {{bookingReference}}) asked for more time to pay {{amount}}, due on {{dueDate}}.\n\nAnswer the request: ${LINK}` },
      IN_APP: { subject: 'More time to pay', body: '{{travellerName}} asked for more time to pay {{amount}}, due on {{dueDate}}.' },
    },
  }),
  T({
    key: 'ADMIN_REFUND_FAILED',
    audience: 'ADMIN',
    description: 'A refund failed and needs an admin (AC8)',
    essential: true,
    variables: ['firstName', 'amount', 'travellerName', 'bookingReference', 'link'],
    channels: {
      EMAIL: { subject: 'Refund failed: {{bookingReference}}', body: `A refund of {{amount}} to {{travellerName}} (booking {{bookingReference}}) failed and needs an admin.\n\nOpen refunds: ${LINK}` },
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
  T({
    key: 'WAITLIST_JOINED',
    audience: 'TRAVELLER',
    description: 'Joined the waiting list of a full trip',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: 'You’re on the waiting list for {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nYou’re on the waiting list for {{cohortTitle}}. When a seat comes up, it goes to whoever has waited longest, and we’ll email you. You pay nothing until you take a seat.\n\nSee my place: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Waiting list', body: 'You’re on the waiting list for {{cohortTitle}}. We’ll tell you when a seat comes up.' },
    },
  }),
  T({
    key: 'WAITLIST_SEAT',
    audience: 'TRAVELLER',
    description: 'A seat came up for someone on the waiting list',
    essential: true,
    variables: ['firstName', 'cohortTitle', 'amount', 'holdExpiresAt', 'link'],
    channels: {
      EMAIL: { subject: 'A seat has come up on {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\nA seat has come up on {{cohortTitle}}, and it’s yours until {{holdExpiresAt}}. After that, it goes to the next person. You can pay the {{amount}} at once or in parts.\n\nTake the seat: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly: a seat on {{cohortTitle}} is yours until {{holdExpiresAt}}. Take it: ${LINK}` },
      IN_APP: { subject: 'A seat has come up', body: 'A seat on {{cohortTitle}} is yours until {{holdExpiresAt}}.' },
    },
  }),
  T({
    key: 'WAITLIST_CLOSED',
    audience: 'TRAVELLER',
    description: 'A trip closed with people still waiting',
    essential: false,
    variables: ['firstName', 'cohortTitle', 'link'],
    channels: {
      EMAIL: { subject: 'No seat came up on {{cohortTitle}}', body: `Assalamu alaikum {{firstName}},\n\n{{cohortTitle}} has closed, and no seat came up for you. We’re sorry. You paid nothing, so there’s nothing to refund.\n\nSee other trips: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Waiting list closed', body: '{{cohortTitle}} has closed, and no seat came up for you.' },
    },
  }),
  T({
    key: 'PAYMENTS_RESUMED',
    audience: 'TRAVELLER',
    description: 'Payments work again after a pause, for those who asked',
    essential: false,
    variables: ['firstName', 'link'],
    channels: {
      EMAIL: { subject: 'You can pay again', body: `Assalamu alaikum {{firstName}},\n\nPayments are working again. If a payment was due while they were paused, you have at least 2 more days for it.\n\nSee my payments: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'You can pay again', body: 'Payments are working again.' },
    },
  }),
  T({
    key: 'COMPLAINT_RECEIVED',
    audience: 'TRAVELLER',
    description: 'A complaint was received',
    essential: false,
    variables: ['firstName', 'number', 'answerBy', 'link'],
    channels: {
      EMAIL: { subject: 'We’ve got your complaint, {{number}}', body: `Assalamu alaikum {{firstName}},\n\nWe’ve got your complaint. Its number is {{number}}, and we’ll answer by {{answerBy}}. It never affects your seat or how we treat you.\n\nSee my complaint: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Complaint received', body: 'Your complaint is {{number}}. We’ll answer by {{answerBy}}.' },
    },
  }),
  T({
    key: 'COMPLAINT_ANSWERED',
    audience: 'TRAVELLER',
    description: 'A complaint was answered',
    essential: false,
    variables: ['firstName', 'number', 'link'],
    channels: {
      EMAIL: { subject: 'We’ve answered your complaint, {{number}}', body: `Assalamu alaikum {{firstName}},\n\nWe’ve answered your complaint {{number}}.\n\nRead the answer: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Complaint answered', body: 'We’ve answered your complaint {{number}}.' },
    },
  }),
  T({
    key: 'URGENT_TAKEN',
    audience: 'TRAVELLER',
    description: 'Someone is dealing with a call for urgent help',
    essential: true,
    variables: ['firstName', 'staffName', 'link'],
    channels: {
      EMAIL: { subject: '{{staffName}} is on it', body: `Assalamu alaikum {{firstName}},\n\n{{staffName}} has your request and will call you. If you’re in danger or very ill, call emergency services first.\n\nSee my request: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'We’re on it', body: '{{staffName}} has your request and will call you.' },
    },
  }),
  T({
    key: 'STAFF_URGENT',
    audience: 'ADMIN',
    description: 'A traveller asked for urgent help during a trip',
    essential: true,
    variables: ['firstName', 'travellerName', 'cohortTitle', 'bookingReference', 'link'],
    channels: {
      EMAIL: { subject: 'URGENT: {{travellerName}} needs help', body: `Assalamu alaikum {{firstName}},\n\n{{travellerName}} on {{cohortTitle}} ({{bookingReference}}) has asked for help now. Open the case and call them.\n\nOpen the case: ${LINK}\n\nHajjly` },
      SMS: { body: `Hajjly URGENT: {{travellerName}} on {{cohortTitle}} needs help now. ${LINK}` },
      IN_APP: { subject: 'Urgent help', body: '{{travellerName}} on {{cohortTitle}} needs help now.' },
    },
  }),
  T({
    key: 'STAFF_COMPLAINT',
    audience: 'ADMIN',
    description: 'A complaint needs an answer',
    essential: false,
    variables: ['firstName', 'number', 'answerBy', 'link'],
    channels: {
      IN_APP: { subject: 'Complaint to answer', body: 'Complaint {{number}} needs an answer by {{answerBy}}.' },
    },
  }),
  T({
    key: 'ADMIN_CLOSE_ACCOUNT',
    audience: 'ADMIN',
    description: 'A traveller asked to close their account',
    essential: false,
    variables: ['firstName', 'travellerName', 'link'],
    channels: {
      EMAIL: { subject: '{{travellerName}} wants to close their account', body: `Assalamu alaikum {{firstName}},\n\n{{travellerName}} has asked us to close their account and delete their data.\n\nOpen messages: ${LINK}\n\nHajjly` },
      IN_APP: { subject: 'Account to close', body: '{{travellerName}} has asked us to close their account.' },
    },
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
  travelDates: '1 to 12 March 2027',
  operatorName: 'Al-Huda Travels',
  packagePrice: '₦4,200,000',
  serviceFee: '₦50,000',
  photoTip: 'For a clear photo: lay the document flat in daylight, keep all four corners in view, and check the text is sharp before you upload.',
  tripAction: 'Join my group',
  travellerName: 'Aisha Bello',
  nextStep: 'Your next payment is on 15 May 2027.',
  dueDate: '15 April 2027',
  dueIn: 'in 3 days',
  missedDate: '15 April',
  fromTitle: 'Tech Professionals Umrah, August 2027',
  moveText: 'moved into',
  fromOperator: 'Al-Huda Travels',
  toOperator: 'Noor Travels',
  subject: 'Change my room type',
  number: 'HC-0147',
  answerBy: 'Friday 16 April',
  staffName: 'Maryam',
  link: 'https://hajjly.com/bookings/…',
};
