import { useEffect, useState } from 'react';
import type { RealtimeEvent } from '@hushh/contracts';
import { realtime, type RealtimeStatus } from '~/services/realtime';

/** Subscribe to validated realtime events for the lifetime of the component. */
export function useRealtime(listener: (event: RealtimeEvent) => void): void {
  useEffect(() => {
    const unsubscribe = realtime.subscribe(listener);
    return unsubscribe;
  }, [listener]);
}

/** Current WebSocket status, mirroring the realtime client's status channel. */
export function useRealtimeStatus(): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>('idle');
  useEffect(() => {
    const listener = (next: RealtimeStatus) => setStatus(next);
    return realtime.subscribeStatus(listener);
  }, []);
  return status;
}