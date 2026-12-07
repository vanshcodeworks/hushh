import { useCallback, useEffect, useState } from 'react';
import type { Room, RoomMember } from '@hushh/contracts';
import { getRoom, listRoomMembers } from '~/services/rooms';
import { isOnline } from '~/services/api-client';

export interface RoomState {
  room: Room | null;
  members: RoomMember[];
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  refresh: () => Promise<void>;
}

export function useRoom(roomId: string): RoomState {
  const [room, setRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [status, setStatus] = useState<RoomState['status']>('pending');
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    if (!roomId) return;
    setStatus('pending');
    setError(false);
    try {
      if (!(await isOnline())) {
        setStatus('error');
        setError(true);
        return;
      }
      const [roomDetails, memberList] = await Promise.all([
        getRoom(roomId),
        listRoomMembers(roomId).catch(() => [] as RoomMember[]),
      ]);
      setRoom(roomDetails);
      setMembers(memberList);
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, [roomId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { room, members, status, error, refresh: load };
}