import { useCallback, useEffect, useState } from 'react';
import type { Message } from '@hushh/contracts';
import { listMessages, sendReceipt } from '~/services/messages';
import { getMe } from '~/services/auth';
import { isOnline } from '~/services/api-client';

export type DropDirection = 'in' | 'out';

export interface DropRow {
  /** Local row id (message id). */
  id: string;
  message: Message;
  direction: DropDirection;
  conversationId: string;
  senderDisplayName?: string;
  senderAvatarUrl?: string;
  verified: boolean;
  unread: boolean;
}

export interface DropsState {
  drops: DropRow[];
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  offline: boolean;
  markRead: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Drops inbox. Reads metadata from the API; playback is handled by the
 * conversation screen so audio decryption happens exactly once per open.
 */
export function useDrops(filter: 'all' | 'unread' | 'sent' = 'all'): DropsState {
  const [drops, setDrops] = useState<DropRow[]>([]);
  const [status, setStatus] = useState<DropsState['status']>('pending');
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
      const [page, me] = await Promise.all([
        listMessages({ limit: 50, kind: filter === 'sent' ? undefined : undefined }),
        getMe().catch(() => null),
      ]);
      const meId = me?.id ?? null;
      const rows: DropRow[] = page.items.map((message) => {
        const outgoing = meId !== null && message.senderId === meId;
        return {
          id: message.id,
          message,
          direction: outgoing ? 'out' : 'in',
          conversationId: message.recipientId ?? message.senderId ?? message.id,
          senderDisplayName: outgoing ? (me?.displayName ?? undefined) : undefined,
          senderAvatarUrl: outgoing ? (me?.avatarUrl ?? undefined) : undefined,
          verified: false,
          unread: !outgoing && message.readAt === null,
        } satisfies DropRow;
      });
      setDrops(rows);
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = useCallback(async (id: string) => {
    try {
      await sendReceipt(id, { type: 'read', at: new Date().toISOString() });
      setDrops((prev) => prev.map((row) => (row.id === id ? { ...row, unread: false } : row)));
    } catch {
      // A failed receipt is retried later; the UI must not claim it was read.
    }
  }, []);

  const visible = filter === 'unread' ? drops.filter((d) => d.unread) : drops;

  return { drops: visible, status, error, offline: status === 'error', markRead, refresh: load };
}