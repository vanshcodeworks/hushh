import { z } from 'zod';
import { id, isoDate } from './common.js';
import { WaveformSchema } from './messages.js';

export const CapsuleStatusSchema = z.enum(['scheduled', 'delivered', 'cancelled', 'expired', 'failed']);
export type CapsuleStatus = z.infer<typeof CapsuleStatusSchema>;

export const CreateCapsuleRequestSchema = z.object({
  id,
  recipientId: id,
  objectId: id,
  deliverAt: isoDate,
  durationMs: z.number().int().min(1),
  waveform: WaveformSchema,
  /** IANA timezone recorded at scheduling time so DST changes can be surfaced to the user. */
  timezone: z.string().min(1).max(64),
  expiresAt: isoDate.optional(),
  note: z.string().max(120).optional(),
});
export type CreateCapsuleRequest = z.infer<typeof CreateCapsuleRequestSchema>;

export const UpdateCapsuleRequestSchema = z.object({
  deliverAt: isoDate.optional(),
  timezone: z.string().max(64).optional(),
  note: z.string().max(120).nullable().optional(),
});
export type UpdateCapsuleRequest = z.infer<typeof UpdateCapsuleRequestSchema>;

export const CapsuleSchema = CreateCapsuleRequestSchema.extend({
  senderId: id,
  status: CapsuleStatusSchema,
  createdAt: isoDate,
  deliveredAt: isoDate.nullable(),
});
export type Capsule = z.infer<typeof CapsuleSchema>;
