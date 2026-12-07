import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { z } from 'zod';
import { PushPayloadSchema, RegisterPushDeviceRequestSchema } from '@hushh/contracts';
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
    void Notifications.setNotificationChannelAsync('calls', {
      name: 'Incoming calls',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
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
