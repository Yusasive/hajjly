import { z } from 'zod';
import { CHANNELS, OPTIONAL_CHANNELS, type Channel, type OptionalChannel } from '../notifications';

/** A-10: an admin edits one template for one channel. */
export const updateTemplateSchema = z.object({
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().min(1).max(5000),
});

export const notificationPrefsSchema = z.object({ channels: z.array(z.enum(OPTIONAL_CHANNELS)).max(3) });

export interface TemplateView {
  key: string;
  channel: Channel;
  audience: string;
  description: string;
  essential: boolean;
  variables: string[];
  subject: string | null;
  body: string;
  /** False while the built-in wording is used. */
  customised: boolean;
  version: number;
  updatedAt: string | null;
}

export interface TemplatePreview {
  subject: string | null;
  body: string;
  /** The finished email, for the EMAIL channel. */
  html?: string;
}

export interface InAppNotice {
  id: string;
  templateKey: string;
  subject: string | null;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface NoticeList {
  items: InAppNotice[];
  unread: number;
}

export interface NotificationPrefs {
  channels: OptionalChannel[];
  /** What the user can receive on: a channel needs a phone or an email. */
  available: OptionalChannel[];
}

export { CHANNELS };

// ------------------------------------------------------------------ Support (T-11, A-06)

export const SUPPORT_STATUSES = ['OPEN', 'PENDING_TRAVELLER', 'RESOLVED'] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const newThreadSchema = z.object({
  subject: z.string().trim().min(3).max(120),
  body: z.string().trim().min(2).max(4000),
  bookingId: z.uuid().optional(),
});

export const replySchema = z.object({ body: z.string().trim().min(1).max(4000), internal: z.boolean().optional() });

export const updateThreadSchema = z.object({
  status: z.enum(SUPPORT_STATUSES).optional(),
  assigneeId: z.uuid().nullable().optional(),
});

export interface SupportMessageView {
  id: string;
  body: string;
  fromStaff: boolean;
  internal?: boolean;
  senderName: string;
  createdAt: string;
}

export interface SupportThreadView {
  id: string;
  subject: string;
  status: SupportStatus;
  booking: { id: string; reference: string } | null;
  traveller: { id: string; name: string; email: string | null; phone: string | null };
  assignee: { id: string; name: string } | null;
  lastMessageAt: string;
  /** Last message came from the traveller: staff owe a reply. */
  awaitingStaff: boolean;
  messages?: SupportMessageView[];
  createdAt: string;
}

// ------------------------------------------------------------------ Trip feedback

const score = z.number().int().min(1).max(5);
export const tripFeedbackSchema = z.object({ guide: score, hotels: score, transport: score, hajjly: score, comment: z.string().trim().max(2000).optional(), mayShare: z.boolean().default(false), contactMe: z.boolean().default(false), emailMe: z.boolean().default(false) });
export type TripFeedbackInput = z.input<typeof tripFeedbackSchema>;
export interface TripFeedbackState {
  /** Open once the traveller is home. */
  open: boolean;
  given: boolean;
}
export interface TripFeedbackView {
  id: string;
  traveller: string;
  cohortTitle: string;
  guide: number;
  hotels: number;
  transport: number;
  hajjly: number;
  comment: string | null;
  mayShare: boolean;
  /** They asked us to get back to them. */
  contactMe: boolean;
  email: string | null;
  createdAt: string;
}

// ------------------------------------------------------------------ Activity

export const ACTIVITY_KINDS = ['PAYMENT', 'DOCUMENT', 'SIGN_IN', 'BOOKING'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const activityQuery = z.object({ kind: z.enum(ACTIVITY_KINDS).optional(), before: z.string().regex(/^\d{1,18}$/).optional() });
export interface ActivityEntry {
  id: string;
  kind: ActivityKind;
  text: string;
  /** "You", "Hajjly" or "Your operator". */
  by: string;
  at: string;
}
export interface ActivityPage {
  entries: ActivityEntry[];
  /** Pass as `before` for older entries. Null at the end. */
  next: string | null;
}
