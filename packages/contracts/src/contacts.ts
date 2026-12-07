import { z } from 'zod';
import { id, isoDate } from './common.js';

export const ContactSchema = z.object({
  id,
  userId: id,
  username: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  status: z.string().nullable(),
  availability: z.string(),
  isFavourite: z.boolean(),
  isBlocked: z.boolean(),
  verified: z.boolean(),
  fingerprintChanged: z.boolean(),
  fingerprint: z.string().nullable(),
  localNotes: z.string().nullable(),
  lastContactAt: isoDate.nullable(),
  createdAt: isoDate,
});
export type Contact = z.infer<typeof ContactSchema>;

export const ContactRequestSchema = z.object({
  id,
  direction: z.enum(['incoming', 'outgoing']),
  userId: id,
  username: z.string(),
  displayName: z.string(),
  fingerprint: z.string(),
  message: z.string().max(200).optional(),
  createdAt: isoDate,
});
export type ContactRequest = z.infer<typeof ContactRequestSchema>;

export const ContactRequestCreateSchema = z.object({
  username: z.string().min(3).max(32).optional(),
  fingerprint: z.string().optional(),
  qrPayload: z.string().optional(),
  message: z.string().max(200).optional(),
});
export type ContactRequestCreate = z.infer<typeof ContactRequestCreateSchema>;

export const ContactUpdateSchema = z.object({
  isFavourite: z.boolean().optional(),
  localNotes: z.string().max(2000).nullable().optional(),
  notificationsMuted: z.boolean().optional(),
});
export type ContactUpdate = z.infer<typeof ContactUpdateSchema>;

export const VerifyContactSchema = z.object({
  fingerprint: z.string().min(8),
  scannedQr: z.string().optional(),
});
export type VerifyContact = z.infer<typeof VerifyContactSchema>;

export const QrInvitePayloadSchema = z.object({
  v: z.literal(1),
  kind: z.literal('hushh-contact'),
  userId: id,
  username: z.string(),
  displayName: z.string(),
  fingerprint: z.string(),
  createdAt: isoDate,
});
export type QrInvitePayload = z.infer<typeof QrInvitePayloadSchema>;
