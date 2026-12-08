import { z } from 'zod';
import { id, isoDate } from './common.js';
import { WaveformSchema } from './messages.js';

export const WaveStatusSchema = z.enum(['active', 'expired', 'deleted']);
export type WaveStatus = z.infer<typeof WaveStatusSchema>;

export const CreateWaveRequestSchema = z.object({
  id,
  objectId: id,
  caption: z.string().max(120).optional(),
  durationMs: z.number().int().min(1),
  waveform: WaveformSchema,
  recipientIds: z.array(id).max(200),
  expiresAt: isoDate,
});
export type CreateWaveRequest = z.infer<typeof CreateWaveRequestSchema>;

export const WaveSchema = CreateWaveRequestSchema.extend({
  authorId: id,
  status: WaveStatusSchema,
  createdAt: isoDate,
  viewCount: z.number().int(),
  reactionCounts: z.record(z.string(), z.number().int()),
  viewed: z.boolean(),
});
export type Wave = z.infer<typeof WaveSchema>;

export const WaveReactionRequestSchema = z.object({ emoji: z.string().min(1).max(8) });
export type WaveReactionRequest = z.infer<typeof WaveReactionRequestSchema>;
