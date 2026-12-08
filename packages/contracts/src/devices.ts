import { z } from 'zod';
import { base64, isoDate } from './common.js';
import { DeviceRegistrationSchema } from './auth.js';

export const DeviceSchema = z.object({
  id: z.string(),
  name: z.string(),
  platform: z.literal('android'),
  fingerprint: z.string(),
  verified: z.boolean(),
  revokedAt: isoDate.nullable(),
  createdAt: isoDate,
  lastSeenAt: isoDate.nullable(),
});
export type Device = z.infer<typeof DeviceSchema>;

export const DeviceBundleSchema = z.object({
  deviceId: z.string(),
  identityPublicKey: base64,
  signingPublicKey: base64,
  signedPreKeyPublic: base64,
  signedPreKeySignature: base64,
  oneTimePreKeys: z.array(z.object({ id: z.number().int(), publicKey: base64 })),
  registrationId: z.number().int(),
  fingerprint: z.string(),
});
export type DeviceBundle = z.infer<typeof DeviceBundleSchema>;

export const PreKeyBundleResponseSchema = z.object({
  userId: z.string(),
  devices: z.array(DeviceBundleSchema),
});
export type PreKeyBundleResponse = z.infer<typeof PreKeyBundleResponseSchema>;

export const RevokeDeviceRequestSchema = z.object({ confirmation: z.literal('REVOKE') });
export type RevokeDeviceRequest = z.infer<typeof RevokeDeviceRequestSchema>;
export { DeviceRegistrationSchema };
