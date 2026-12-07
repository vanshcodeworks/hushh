import { useCallback, useEffect, useState } from 'react';
import { getMe, logout } from '~/services/auth';
import type { UserSelf } from '@hushh/contracts';
import { isOnline } from '~/services/api-client';
import { router } from 'expo-router';

export interface ProfileState {
  me: UserSelf | null;
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

/** Profile is the same object the API uses; the local cache is never shown as authoritative. */
export function useProfile(): ProfileState {
  const [me, setMe] = useState<UserSelf | null>(null);
  const [status, setStatus] = useState<ProfileState['status']>('pending');
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setStatus('pending');
    setError(false);
    try {
      if (!(await isOnline())) {
        setStatus('error');
        setError(true);
        return;
      }
      setMe(await getMe());
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const signOut = useCallback(async () => {
    try {
      await logout();
    } catch {
      // Local tokens are cleared by the auth service even if the call fails.
    }
    setMe(null);
    router.replace('/(onboarding)/sign-in');
  }, []);

  return { me, status, error, logout: signOut, refresh: load };
}