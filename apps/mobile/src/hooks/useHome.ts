import { useCallback, useEffect, useState } from 'react';
import { listContacts, updateContact } from '~/services/contacts';
import { getMe, updateMe } from '~/services/auth';
import type { Contact } from '@hushh/contracts';
import { isOnline } from '~/services/api-client';

export interface HomeState {
  favourites: Contact[];
  recent: Contact[];
  availability: 'available' | 'busy' | 'offline' | 'hidden';
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  offline: boolean;
  toggleAvailability: () => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Home-screen data. Every failure surfaces an error state — the UI never shows
 * fabricated contacts.
 */
export function useHome(): HomeState {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [availability, setAvailability] = useState<HomeState['availability']>('available');
  const [status, setStatus] = useState<HomeState['status']>('pending');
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
      const [list, me] = await Promise.all([listContacts(), getMe()]);
      setContacts(list);
      setAvailability(me.availability);
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleAvailability = useCallback(async () => {
    const next = availability === 'available' ? 'busy' : 'available';
    setAvailability(next);
    try {
      await updateMe({ availability: next });
    } catch {
      setAvailability(availability);
    }
  }, [availability]);

  return {
    favourites: contacts.filter((c) => c.isFavourite),
    recent: contacts.slice(0, 8),
    availability,
    status,
    error,
    offline: status === 'error',
    toggleAvailability,
    refresh: load,
  };
}

export { updateContact };