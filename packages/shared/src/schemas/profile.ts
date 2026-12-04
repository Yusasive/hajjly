import { z } from 'zod';
import { COMMUNITY_TAGS, CONSENT_TYPES } from '../enums';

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

export const recordConsentSchema = z.object({
  type: z.enum(CONSENT_TYPES),
  version: z.string().min(1).max(32),
  granted: z.boolean(),
});
export type RecordConsent = z.infer<typeof recordConsentSchema>;
