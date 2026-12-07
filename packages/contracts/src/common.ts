import { z } from 'zod';

export const id = z.string().uuid();
export const base64 = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/, 'must be base64');
export const isoDate = z.string().datetime({ offset: true });
export const username = z
  .string()
  .min(3)
  .max(32)
  .regex(/^[a-z0-9_]+$/, 'lowercase letters, digits and underscores only');
export const displayName = z.string().min(1).max(64);
export const password = z.string().min(12).max(256);
/** Base64 of exactly 32 bytes, without relying on Node's Buffer in React Native. */
export const sha256 = z
  .string()
  .regex(/^[A-Za-z0-9+/]{43}=?$/, 'must be base64 of 32 bytes')
  .optional();
export const pagination = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const HealthSchema = z.object({
  status: z.enum(['ok', 'degraded', 'error']),
  service: z.literal('hushh-api'),
  version: z.string(),
  uptimeSeconds: z.number(),
  checks: z.record(z.string(), z.enum(['ok', 'error'])),
});
export type Health = z.infer<typeof HealthSchema>;

export const PrivacySettingSchema = z.object({
  readReceipts: z.boolean().default(false),
  lastSeen: z.enum(['everyone', 'contacts', 'nobody']).default('contacts'),
  availability: z.enum(['available', 'busy', 'offline', 'hidden']).default('available'),
  disappearingDefaultSeconds: z.number().int().min(0).max(2592000).default(0),
  allowAddressBookDiscovery: z.boolean().default(false),
  transcriptionEnabled: z.boolean().default(false),
  playReceipts: z.boolean().default(false),
  emergencyAlerts: z.boolean().default(false),
});
export type PrivacySettings = z.infer<typeof PrivacySettingSchema>;
