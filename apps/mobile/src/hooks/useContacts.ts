import { useCallback, useEffect, useState } from 'react';
import type { Contact } from '@hushh/contracts';
import { listContacts } from '~/services/contacts';
import { isOnline } from '~/services/api-client';

export interface ContactsState {
  contacts: Contact[];
  favourites: Contact[];
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  offline: boolean;
  refresh: () => Promise<void>;
}

/** Contacts come from the API; no local address-book upload is performed. */
export function useContacts(): ContactsState {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [status, setStatus] = useState<ContactsState['status']>('pending');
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
      setContacts(await listContacts());
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    contacts,
    favourites: contacts.filter((c) => c.isFavourite),
    status,
    error,
    offline: status === 'error',
    refresh: load,
  };
}