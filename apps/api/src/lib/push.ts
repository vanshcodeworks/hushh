import { PushPayloadSchema, notificationCategoryIdForKind, type PushPayload } from '@hushh/contracts';
import type { NotificationDeviceRow } from './devices-repo.js';

/**
 * Push sender. Payload content is fixed by `PushPayloadSchema`: a generic sentence
 * plus an opaque id. If FCM is not configured the sender is a no-op and never
 * logs message content.
 */
export interface PushSender {
  send(device: { token: string }, payload: PushPayload): Promise<void>;
}

/**
 * FCM `data` for a payload: the opaque routing fields plus, for kinds with
 * quick actions, `categoryId` — the key expo-notifications' Android builder
 * reads (`notificationData["categoryId"]`) to attach the on-device
 * registered category actions ("Reply with voice" / "Call back").
 * Kinds without actions (capsule/wave) get no categoryId, unchanged.
 */
export function fcmDataForPayload(payload: PushPayload): Record<string, string> {
  const categoryId = notificationCategoryIdForKind(payload.data.kind);
  return categoryId ? { ...payload.data, categoryId } : { ...payload.data };
}

/**
 * Android channel per push kind. Channels are created on-device in
 * `configureNotifications` (mobile): `calls` (max importance) for call
 * pushes, `messages` (heads-up) for everything else. The channel also pins
 * the bundled custom sound (assets/notification-sound.wav), so FCM needs no
 * sound field; `notification` content stays generic (no names/content).
 */
export function channelIdForKind(kind: PushPayload['data']['kind']): string {
  return kind === 'call' ? 'calls' : 'messages';
}

export function isGenericPushPayload(payload: unknown): boolean {
  const parsed = PushPayloadSchema.safeParse(payload);
  if (!parsed.success) return false;
  const data = payload as { data?: Record<string, unknown> };
  if (data.data && 'audio' in data.data) return false;
  return true;
}

export class NoopPushSender implements PushSender {
  async send(): Promise<void> {
    /* no credentials configured; intentionally silent */
  }
}

export class FcmPushSender implements PushSender {
  private constructor(private readonly app: { messaging(): { send(message: unknown): Promise<string> } }) {}

  static async create(serviceAccountJson: string): Promise<FcmPushSender> {
    const { default: admin } = await import('firebase-admin');
    const serviceAccount = JSON.parse(serviceAccountJson) as Record<string, unknown>;
    const app = admin.apps.length
      ? admin.apps[0]!
      : admin.initializeApp({ credential: admin.credential.cert(serviceAccount as object) });
    return new FcmPushSender(app as never);
  }

  async send(device: { token: string }, payload: PushPayload): Promise<void> {
    await this.app.messaging().send({
      token: device.token,
      notification: { title: payload.title, body: payload.body },
      data: fcmDataForPayload(payload),
      android: { priority: 'high', notification: { channelId: channelIdForKind(payload.data.kind) } },
    });
  }
}

export type NotificationDeviceLike = NotificationDeviceRow;