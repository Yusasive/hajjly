import { z } from 'zod';
import { COMMUNITY_TAGS, CONSENT_TYPES } from '../enums';
import { nextOfKinSchema } from './fulfilment';

const name = z.string().trim().min(1, 'Required').max(80);

export const updateProfileSchema = z.object({
  firstName: name,
  lastName: name,
  profession: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  interests: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  communityTags: z.array(z.enum(COMMUNITY_TAGS)).max(5).default([]),
});
export type UpdateProfile = z.input<typeof updateProfileSchema>;

/** Kept off the main profile form: each part is saved on its own. */
export const profileDetailsSchema = z.object({
  whatsapp: z.union([z.string().trim().regex(/^\+?[0-9][0-9 ]{6,19}$/, 'Enter a phone number with country code, e.g. +234 803 000 0000.'), z.literal('')]).optional(),
  nextOfKin: nextOfKinSchema.nullable().optional(),
});

const AVATAR_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export const updateAvatarSchema = z.object({
  avatarUrl: z
    .string()
    .max(95_000, 'Image is too large. Choose a smaller photo.')
    .regex(AVATAR_DATA_URL, 'Choose a JPEG, PNG or WebP image.')
    .nullable(),
});
export type UpdateAvatar = z.input<typeof updateAvatarSchema>;

export const recordConsentSchema = z.object({
  type: z.enum(CONSENT_TYPES),
  version: z.string().min(1).max(32),
  granted: z.boolean(),
});
export type RecordConsent = z.infer<typeof recordConsentSchema>;
