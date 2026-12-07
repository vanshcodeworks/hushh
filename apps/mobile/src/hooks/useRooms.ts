import { useCallback, useEffect, useState } from 'react';
import type { Room } from '@hushh/contracts';
import { listRooms, createRoom, joinRoom, leaveRoom } from '~/services/rooms';
import { isOnline } from '~/services/api-client';

export interface RoomsState {
  rooms: Room[];
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  create: (name: string) => Promise<void>;
  join: (id: string) => Promise<void>;
  leave: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useRooms(): RoomsState {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [status, setStatus] = useState<RoomsState['status']>('pending');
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
      setRooms(await listRooms());
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = useCallback(
    async (name: string) => {
      try {
        await createRoom({ name, memberIds: [] });
        await load();
      } catch {
        setError(true);
      }
    },
    [load],
  );

  const join = useCallback(
    async (id: string) => {
      try {
        await joinRoom(id);
        await load();
      } catch {
        setError(true);
      }
    },
    [load],
  );

  const leave = useCallback(
    async (id: string) => {
      try {
        await leaveRoom(id);
        setRooms((prev) => prev.filter((room) => room.id !== id));
      } catch {
        setError(true);
      }
    },
    [],
  );

  return { rooms, status, error, create, join, leave, refresh: load };
}