import { useCallback, useEffect, useState } from 'react';
import type { Contact } from '@hushh/contracts';
import { listContacts, updateContact, setBlocked, requestContact, verifyContact } from '~/services/contacts';
import { getPreKeyBundle } from '~/services/devices';
import { isOnline } from '~/services/api-client';

export interface ContactDetailState {
  contact: Contact | null;
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  /** Run a Trust Check comparison; only a matching fingerprint returns verified. */
  verify: () => Promise<void>;
  block: (blocked: boolean) => Promise<void>;
  sendRequest: () => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * A contact detail. Nothing is labelled verified unless a fingerprint comparison
 * actually happened; the API endpoint only confirms a match.
 */
export function useContactDetail(contactId: string): ContactDetailState {
  const [contact, setContact] = useState<Contact | null>(null);
  const [status, setStatus] = useState<ContactDetailState['status']>('pending');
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
      const contacts = await listContacts();
      const found = contacts.find((c) => c.id === contactId || c.userId === contactId) ?? null;
      setContact(found);
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, [contactId]);

  useEffect(() => {
    void load();
  }, [load]);

  const verify = useCallback(async () => {
    if (!contact) return;
    try {
      const comparison = await verifyContact(contact.userId, { fingerprint: contact.fingerprint ?? '' });
      if (!comparison.verified) {
        setError(true);
        return;
      }
      setContact((prev) => (prev ? { ...prev, verified: true, fingerprintChanged: false } : prev));
    } catch {
      setError(true);
    }
  }, [contact]);

  const block = useCallback(
    async (blocked: boolean) => {
      if (!contact) return;
      try {
        await setBlocked(contact.userId, blocked);
        setContact((prev) => (prev ? { ...prev, isFavourite: false } : prev));
      } catch {
        setError(true);
      }
    },
    [contact],
  );

  const sendRequest = useCallback(async () => {
    try {
      // Resolve the peer's identity from the API so the request is bound to a
      // real user rather than a typed-in string.
      const bundle = await getPreKeyBundle(contactId);
      const identity = bundle.userId;
      await requestContact({ qrPayload: JSON.stringify({ userId: identity }) });
      await load();
    } catch {
      setError(true);
    }
  }, [contactId, load]);

  return {
    contact,
    status,
    error,
    verify,
    block,
    sendRequest,
    refresh: load,
  };
}

export { updateContact };