import { z } from 'zod';
import { displayName, id, isoDate, PrivacySettingSchema, username } from './common.js';

export const UserPublicSchema = z.object({
  id,
  username,
  displayName,
  avatarUrl: z.string().url().nullable(),
  status: z.string().max(120).nullable(),
  availability: z.enum(['available', 'busy', 'offline', 'hidden']),
  identityFingerprint: z.string(),
  createdAt: isoDate,
});
export type UserPublic = z.infer<typeof UserPublicSchema>;

export const UserSelfSchema = UserPublicSchema.extend({
  email: z.string().email().nullable(),
  emailVerified: z.boolean(),
  privacy: PrivacySettingSchema,
  devices: z.array(z.object({ id: z.string(), name: z.string(), createdAt: isoDate, lastSeenAt: isoDate.nullable() })),
});
export type UserSelf = z.infer<typeof UserSelfSchema>;

export const UpdateUserRequestSchema = z
  .object({
    displayName: displayName.optional(),
    status: z.string().max(120).nullable().optional(),
    avatarUrl: z.string().url().nullable().optional(),
    availability: z.enum(['available', 'busy', 'offline', 'hidden']).optional(),
    privacy: PrivacySettingSchema.partial().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'empty update');
export type UpdateUserRequest = z.infer<typeof UpdateUserRequestSchema>;
