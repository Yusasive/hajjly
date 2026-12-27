import { z } from 'zod';
import type { Money } from '../money';
import { FAMILY_RELATIONS, LANGUAGES, PACKING_KEYS, SUPPORT_NEED_KEYS, TEXT_SIZES } from '../trip';
import { uuid } from './common';

const text = (max: number) => z.string().trim().max(max);
const phone = z.union([z.string().trim().regex(/^\+?[0-9][0-9 ]{2,19}$/, 'Digits only, with the country code.'), z.literal('')]);

/** What an admin fills in for a departure. Everything travellers see on My trip, Travel pack and Today. */
export const tripInfoSchema = z.object({
  /** Marks made-up details, so nobody takes them for real ones. */
  sample: z.boolean().default(false),
  departureCity: text(80).default(''),
  /** Where and when to meet at the airport. */
  meetAt: text(200).default(''),
  days: z
    .array(
      z.object({
        title: text(120).min(1),
        text: text(400).default(''),
        /** The day by the hour. */
        plan: z.array(z.object({ time: text(30).min(1), title: text(120).min(1), text: text(200).default('') })).max(20).default([]),
      }),
    )
    .max(40)
    .default([]),
  flights: z.array(z.object({ route: text(120).min(1), number: text(30).default(''), departs: text(60).default(''), arrives: text(60).default('') })).max(8).default([]),
  bags: text(300).default(''),
  hotels: z
    .array(z.object({ city: text(60).min(1), name: text(120).min(1), nights: z.number().int().min(1).max(40), fromDay: z.number().int().min(1).max(40), address: text(200).default(''), nameArabic: text(160).default(''), addressArabic: text(240).default(''), phone: phone.default('') }))
    .max(6)
    .default([]),
  guides: z.array(z.object({ name: text(120).min(1), role: text(200).default(''), phone: phone.default('') })).max(6).default([]),
  meetingPoint: text(200).default(''),
  hajjlyPhone: phone.default(''),
  emergencyPhone: phone.default(''),
  /** The group's travel insurance, if it has one. */
  insurer: text(120).default(''),
  policyNumber: text(60).default(''),
  insurancePhone: phone.default(''),
  /** The Nigerian mission in Saudi Arabia. */
  missionPhone: phone.default(''),
  /** The scholar who checked the Umrah guide. Empty until someone has. */
  guideCheckedBy: text(120).default(''),
});
export type TripInfo = z.output<typeof tripInfoSchema>;
export type TripInfoInput = z.input<typeof tripInfoSchema>;

export interface TripView {
  bookingId: string;
  info: TripInfo | null;
  packing: string[];
  /** The room the operator gave them, if any. */
  room: string | null;
  visaApproved: boolean;
  group: { choice: GroupChoice | null; hellos: number; ready: boolean };
}

export const packingSchema = z.object({ items: z.array(z.enum(PACKING_KEYS as [string, ...string[]])).max(PACKING_KEYS.length) });

// ------------------------------------------------------------------ Group

export type GroupChoice = 'MAIN' | 'WOMEN';
export const helloSchema = z.object({ body: z.string().trim().min(2, 'Write a line first.').max(240) });
/** Everyone in a WhatsApp group can see your number, so joining needs a yes. */
export const groupChoiceSchema = z.object({ group: z.enum(['MAIN', 'WOMEN']), agreed: z.literal(true, { message: 'Tick the box first, or stay with email.' }) });

export interface HelloView {
  id: string;
  name: string;
  /** "Product designer, Lagos" */
  work: string;
  body: string;
  mine: boolean;
}
export interface GroupView {
  hellos: HelloView[];
  choice: GroupChoice | null;
  hasWomensGroup: boolean;
  visaApproved: boolean;
  /** The invite, once the visa is approved and they asked to join. */
  inviteUrl: string | null;
}

// ------------------------------------------------------------------ Support and room

export const needsSchema = z
  .object({
    support: z.array(z.enum(SUPPORT_NEED_KEYS)).max(SUPPORT_NEED_KEYS.length).default([]),
    about: text(1000).default(''),
    shareWith: text(120).default(''),
    lowerFloor: z.boolean().default(false),
    ownRoom: z.boolean().default(false),
    agreed: z.boolean().default(false),
  })
  .refine((v) => v.agreed || (!v.support.length && !v.about), { path: ['agreed'], message: 'Tick the box so we can share it with the people who’ll help you.' });
export type NeedsInput = z.input<typeof needsSchema>;
export type NeedsData = Omit<z.output<typeof needsSchema>, 'agreed'>;

export interface NeedsView {
  needs: (NeedsData & { savedAt: string }) | null;
  reply: { text: string; room: string | null; arranged: boolean; at: string } | null;
}
export const needsReplySchema = z.object({ text: z.string().trim().min(2, 'Write a reply first.').max(1000), room: text(120).optional(), arranged: z.boolean().default(false) });

// ------------------------------------------------------------------ Family

export const addFamilySchema = z.object({
  firstName: z.string().trim().min(1, 'Add their first name.').max(80),
  lastName: z.string().trim().min(1, 'Add their last name.').max(80),
  relation: z.enum(FAMILY_RELATIONS),
  email: z.union([z.email('Enter a full email address, or leave it empty.').transform((v) => v.toLowerCase()), z.literal('')]).optional(),
  agreed: z.literal(true, { message: 'Check with them first, then tick the box.' }),
});
export const keepTogetherSchema = z.object({ keepTogether: z.boolean() });

// ------------------------------------------------------------------ Payment links

export const createPaymentLinkSchema = z.object({
  instalmentId: uuid,
  forName: z.string().trim().min(1, 'Add who it’s for, so you can tell links apart.').max(80),
  note: text(300).optional(),
});
export interface PaymentLinkView {
  id: string;
  url: string;
  forName: string;
  note: string | null;
  amount: Money;
  dueDate: string;
  state: PaymentLinkState;
  paidBy: string | null;
}
export type PaymentLinkState = 'OPEN' | 'PAID' | 'CLOSED';

/** What someone with the link sees: nothing about papers, other payments or contact details. */
export interface PublicPaymentLinkView {
  state: PaymentLinkState;
  travellerFirstName: string;
  forName: string;
  note: string | null;
  amount: Money;
  charge: Money;
  trip: { title: string; departureDate: string; returnDate: string; operatorName: string };
  dueDate: string;
}
export const payByLinkSchema = z.object({
  name: z.string().trim().min(1, 'Add your name first.').max(120),
  email: z.email('Enter a full email address, so we can send your receipt.').transform((v) => v.toLowerCase()),
});

// ------------------------------------------------------------------ Profile

export const preferencesSchema = z.object({
  language: z.enum(LANGUAGES.map(([k]) => k) as ['en', 'ha', 'yo', 'ig']),
  textSize: z.enum(TEXT_SIZES),
  lessData: z.boolean(),
  listen: z.boolean(),
});

/** From the approved passport, typed in by whoever checked it. */
export const passportSchema = z.object({
  fullName: z.string().trim().min(3).max(160),
  number: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,12}$/, 'Letters and digits only.'),
  dateOfBirth: z.iso.date(),
  nationality: z.string().trim().min(3).max(60),
  expiresOn: z.iso.date(),
});
export type PassportDetails = z.output<typeof passportSchema>;
/** The number is cut to its last three characters. */
export type PassportView = Omit<PassportDetails, 'number'> & { numberEnding: string };
