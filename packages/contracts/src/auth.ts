import { z } from 'zod';
import { base64, displayName, id, password, username } from './common.js';

export const DeviceRegistrationSchema = z.object({
  id: z.string().min(8).max(128),
  name: z.string().min(1).max(64),
  platform: z.literal('android'),
  identityPublicKey: base64,
  signingPublicKey: base64,
  signedPreKeyPublic: base64,
  signedPreKeySignature: base64,
  oneTimePreKeys: z.array(z.object({ id: z.number().int(), publicKey: base64 })).max(100),
  registrationId: z.number().int().min(1).max(0x7fffffff),
});
export type DeviceRegistration = z.infer<typeof DeviceRegistrationSchema>;

export const RegisterRequestSchema = z.object({
  username,
  displayName,
  email: z.string().email().optional(),
  password,
  device: DeviceRegistrationSchema,
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  identifier: z.string().min(3).max(254),
  password,
  deviceId: z.string().min(8).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const TokenPairSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int(),
});
export type TokenPair = z.infer<typeof TokenPairSchema>;

export const RefreshRequestSchema = z.object({ refreshToken: z.string() });
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

export const AuthResponseSchema = TokenPairSchema.extend({
  user: z.object({ id: id, username, displayName, createdAt: z.string() }),
  deviceId: z.string(),
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const VerifyRequestSchema = z.object({ code: z.string().length(6).regex(/^\d+$/) });
export type VerifyRequest = z.infer<typeof VerifyRequestSchema>;
