import { useCallback, useEffect, useState } from 'react';
import type { Message } from '@hushh/contracts';
import { listMessages, createMessage } from '~/services/messages';
import { getPreKeyBundle } from '~/services/devices';
import { listContacts } from '~/services/contacts';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { isOnline } from '~/services/api-client';
import { enqueue } from '~/services/outbox';
import { uuid } from '~/services/uuid';

export interface ConversationRow {
  id: string;
  message: Message;
  outgoing: boolean;
  verified: boolean;
  senderDisplayName?: string;
  senderAvatarUrl?: string;
}

export interface SendDropInput {
  /** Ciphertext produced locally by the recorder. */
  ciphertext: Uint8Array;
  durationMs: number;
  waveform: number[];
  replyToId?: string | null;
}

export interface ConversationState {
  contact: { id: string; displayName: string; verified: boolean } | null;
  messages: ConversationRow[];
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  offline: boolean;
  send: (input: SendDropInput) => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Conversation timeline. Sending is: encrypt locally for the recipient's device
 * bundle → upload the ciphertext → queue the message. The app never uploads audio.
 */
export function useConversation(conversationId: string): ConversationState {
  const [contact, setContact] = useState<ConversationState['contact']>(null);
  const [messages, setMessages] = useState<ConversationRow[]>([]);
  const [status, setStatus] = useState<ConversationState['status']>('pending');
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
      const [page, contacts] = await Promise.all([
        listMessages({ limit: 100 }),
        listContacts().catch(() => []),
      ]);
      const rows: ConversationRow[] = page.items
        .filter((message) => message.recipientId === conversationId || message.senderId === conversationId)
        .map((message) => ({
          id: message.id,
          message,
          outgoing: message.senderId !== conversationId,
          verified: false,
        }));
      setMessages(rows);
      setContact(
        contacts.find((c) => c.userId === conversationId)
          ? {
              id: conversationId,
              displayName: contacts.find((c) => c.userId === conversationId)!.displayName,
              verified: contacts.find((c) => c.userId === conversationId)!.verified,
            }
          : { id: conversationId, displayName: 'conversation', verified: false },
      );
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, [conversationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = useCallback(
    async (input: SendDropInput) => {
      // 1. Resolve the recipient device bundle so we can wrap the content key.
      const bundle = await getPreKeyBundle(conversationId);
      if (bundle.devices.length === 0) throw new Error('recipient has no registered device');

      // 2. Encrypt on this device (wrapped content keys, XChaCha20-Poly1305).
      const adapter = getCryptoAdapter();
      const envelope = await adapter.encryptVoice(input.ciphertext, bundle.devices);
      input.ciphertext.fill(0);

      // 3. Queue the ciphertext for upload; the outbox owns retries.
      //    The message is only ever "sent" once the API has acknowledged it.
      await enqueue({
        id: uuid(),
        kind: 'drop',
        recipientId: conversationId,
        replyToId: input.replyToId ?? undefined,
        durationMs: input.durationMs,
        waveform: input.waveform,
        envelope,
      });
      await load();
    },
    [conversationId, load],
  );

  return { contact, messages, status, error, offline: status === 'error', send, refresh: load };
}

export { createMessage };