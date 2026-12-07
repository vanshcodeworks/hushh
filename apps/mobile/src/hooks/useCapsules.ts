import { useCallback, useEffect, useState } from 'react';
import type { Capsule } from '@hushh/contracts';
import { listCapsules, deleteCapsule } from '~/services/capsules';
import { isOnline } from '~/services/api-client';

export interface CapsulesState {
  capsules: Capsule[];
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  cancel: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useCapsules(): CapsulesState {
  const [capsules, setCapsules] = useState<Capsule[]>([]);
  const [status, setStatus] = useState<CapsulesState['status']>('pending');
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
      setCapsules(await listCapsules());
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = useCallback(async (id: string) => {
    try {
      await deleteCapsule(id);
      setCapsules((prev) => prev.filter((capsule) => capsule.id !== id));
    } catch {
      setError(true);
    }
  }, []);

  return { capsules, status, error, cancel, refresh: load };
}