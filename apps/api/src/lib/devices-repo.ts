/** Shape of a notification_devices row, used by push adapters. */
export interface NotificationDeviceRow {
  id: string;
  userId: string;
  deviceId: string;
  token: string;
  platform: string;
  createdAt: Date;
}