import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { z } from 'zod';
import {
  NOTIFICATION_ACTION_IDS,
  NOTIFICATION_CATEGORY_IDS,
  PushPayloadSchema,
  RegisterPushDeviceRequestSchema,
} from '@hushh/contracts';
import { apiRequest } from './api-client';
import { getDeviceId } from './token-store';

export function configureNotifications(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
  if (Platform.OS === 'android') {
    // Custom sound bundled via the expo-notifications plugin `sounds` option
    // (assets/notification-sound.wav). Channel ids are stable: Android
    // freezes channel settings after first creation, so never reuse an id
    // with different settings.
    void Notifications.setNotificationChannelAsync('messages', {
      name: 'Drops and messages',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'notification-sound.wav',
      vibrationPattern: [0, 120, 60, 120],
      enableVibrate: true,
    }).catch(() => undefined);
    void Notifications.setNotificationChannelAsync('calls', {
      name: 'Incoming calls',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'notification-sound.wav',
      vibrationPattern: [0, 250, 120, 250, 120, 250],
      enableVibrate: true,
    }).catch(() => undefined);
  }
  registerNotificationCategories();
}

/**
 * Quick-action categories for push notifications.
 *
 * No config-plugin surgery is needed on SDK 58: categories are registered at
 * runtime (`setNotificationCategoryAsync`, persisted by expo-notifications),
 * and the server attaches `data.categoryId` to Drop/Call pushes (see API
 * `push.ts`), which the Android builder reads to add these buttons.
 *
 * Honest limits:
 * - The category must be registered before a push arrives; registration
 *   happens here on every app launch, and a device token can only exist
 *   after a launch, so in practice the category predates the first push.
 * - Tapping an action foregrounds the app (`opensAppToForeground`) and is
 *   delivered as a notification response: handled in `_layout.tsx` via
 *   `routeForNotification`. Recording/calling still happen in the app after
 *   that tap; the notification itself does no audio work.
 * - Failures are swallowed: a device where categories are unavailable simply
 *   shows the notification without action buttons.
 */
export function registerNotificationCategories(): void {
  const categories: Array<Parameters<typeof Notifications.setNotificationCategoryAsync>> = [
    [
      NOTIFICATION_CATEGORY_IDS.drop,
      [
        {
          identifier: NOTIFICATION_ACTION_IDS.replyWithVoice,
          buttonTitle: 'Reply with voice',
          options: { opensAppToForeground: true },
        },
      ],
    ],
    [
      NOTIFICATION_CATEGORY_IDS.call,
      [
        {
          identifier: NOTIFICATION_ACTION_IDS.callBack,
          buttonTitle: 'Call back',
          options: { opensAppToForeground: true },
        },
      ],
    ],
  ];
  for (const [identifier, actions] of categories) {
    void Notifications.setNotificationCategoryAsync(identifier, actions).catch((error: unknown) => {
      console.warn('[notifications] category registration failed', identifier, error);
    });
  }
}

/** Must be called from an explicit user action, never during onboarding silently. */
export async function requestPushPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const next = await Notifications.requestPermissionsAsync();
  return next.granted;
}

export async function registerPushToken(): Promise<string> {
  const granted = await requestPushPermission();
  if (!granted) throw new Error('Notification permission was not granted');
  const token = await Notifications.getDevicePushTokenAsync();
  const deviceId = await getDeviceId();
  const body = RegisterPushDeviceRequestSchema.parse({ token: String(token.data), platform: 'android', deviceId });
  await apiRequest({ method: 'POST', path: '/notifications/devices', body });
  return String(token.data);
}

export async function unregisterPushToken(token: string): Promise<void> {
  await apiRequest({ method: 'DELETE', path: `/notifications/devices/${encodeURIComponent(token)}` });
}

export function parsePushPayload(data: unknown): z.infer<typeof PushPayloadSchema> | null {
  const parsed = PushPayloadSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}
