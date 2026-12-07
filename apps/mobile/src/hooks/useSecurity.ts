import { useCallback, useEffect, useState } from 'react';
import type { Contact, Device, UserSelf } from '@hushh/contracts';
import { getMe, deleteMe } from '~/services/auth';
import { listDevices, revokeDevice } from '~/services/devices';
import { listContacts } from '~/services/contacts';
import { router } from 'expo-router';

export interface SecurityState {
  me: UserSelf | null;
  devices: Device[];
  contacts: Contact[];
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  revokeDevice: (deviceId: string) => Promise<void>;
  deleteAccount: () => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Security Center data. Revocation is confirmed with the exact phrase the API
 * requires, and the local session is dropped afterwards.
 */
export function useSecurity(): SecurityState {
  const [me, setMe] = useState<UserSelf | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [status, setStatus] = useState<SecurityState['status']>('pending');
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setStatus('pending');
    setError(false);
    try {
      const [profile, deviceList, contactList] = await Promise.all([
        getMe(),
        listDevices(),
        listContacts(),
      ]);
      setMe(profile);
      setDevices(deviceList);
      setContacts(contactList);
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = useCallback(
    async (deviceId: string) => {
      try {
        await revokeDevice(deviceId);
        setDevices((prev) =>
          prev.map((device) =>
            device.id === deviceId ? { ...device, revokedAt: new Date().toISOString() } : device,
          ),
        );
      } catch {
        // Keep the device listed; the user must know revocation did not happen.
      }
    },
    [],
  );

  const removeAccount = useCallback(async () => {
    try {
      await deleteMe('DELETE_ACCOUNT');
    } catch {
      // Local session is cleared regardless; the API call is best-effort.
    } finally {
      const { clearTokens } = await import('~/services/token-store');
      await clearTokens();
      router.replace('/(onboarding)/sign-in');
    }
  }, []);

  return { me, devices, contacts, status, error, revokeDevice: revoke, deleteAccount: removeAccount, refresh: load };
}