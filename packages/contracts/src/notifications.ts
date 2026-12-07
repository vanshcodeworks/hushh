import { z } from 'zod';

/**
 * Push payloads contain a generic body only. Audio, transcripts, keys, names and
 * message content are deliberately absent.
 */
export const PushPayloadSchema = z.object({
  title: z.literal('HUSHH'),
  body: z.enum([
    'You have a new private Drop.',
    'You have a new private Ping.',
    'You have an incoming call.',
    'A Capsule was delivered.',
    'You have a new Wave.',
  ]),
  data: z.object({
    kind: z.enum(['drop', 'ping', 'call', 'capsule', 'wave']),
    opaqueId: z.string(),
  }),
});
export type PushPayload = z.infer<typeof PushPayloadSchema>;

export const RegisterPushDeviceRequestSchema = z.object({
  token: z.string().min(8),
  platform: z.literal('android'),
  deviceId: z.string().min(8),
});
export type RegisterPushDeviceRequest = z.infer<typeof RegisterPushDeviceRequestSchema>;
