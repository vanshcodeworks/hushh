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

/**
 * expo-notifications action categories for push quick actions.
 *
 * The category id travels in the FCM `data.categoryId` field (Android reads
 * it as `notificationData["categoryId"]`); the actions themselves are
 * registered on-device with `setNotificationCategoryAsync` (see mobile
 * `configureNotifications`). Push bodies stay generic — actions carry no
 * content, they only route the app to the recorder/call screen.
 */
export const NOTIFICATION_CATEGORY_IDS = {
  drop: 'hushh-drop',
  call: 'hushh-call',
} as const;

export const NOTIFICATION_ACTION_IDS = {
  replyWithVoice: 'reply-with-voice',
  callBack: 'call-back',
} as const;

export type PushKind = PushPayload['data']['kind'];

/** Category for a push kind, or null when that kind has no quick actions. */
export function notificationCategoryIdForKind(kind: PushKind): string | null {
  switch (kind) {
    case 'drop':
    case 'ping':
      return NOTIFICATION_CATEGORY_IDS.drop;
    case 'call':
      return NOTIFICATION_CATEGORY_IDS.call;
    default:
      return null;
  }
}

export const RegisterPushDeviceRequestSchema = z.object({
  token: z.string().min(8),
  platform: z.literal('android'),
  deviceId: z.string().min(8),
});
export type RegisterPushDeviceRequest = z.infer<typeof RegisterPushDeviceRequestSchema>;
