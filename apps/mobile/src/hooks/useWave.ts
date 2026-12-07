import { useCallback, useEffect, useState } from 'react';
import type { Wave } from '@hushh/contracts';
import { listWaves, reactToWave, deleteWave } from '~/services/wave';
import { isOnline } from '~/services/api-client';
import { getMe } from '~/services/auth';

export interface WaveState {
  waves: Wave[];
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  react: (id: string, emoji: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useWave(): WaveState {
  const [waves, setWaves] = useState<Wave[]>([]);
  const [status, setStatus] = useState<WaveState['status']>('pending');
  const [error, setError] = useState(false);
  const [meId, setMeId] = useState<string | null>(null);

  useEffect(() => {
    void getMe()
      .then((me) => setMeId(me.id))
      .catch(() => setMeId(null));
  }, []);

  const load = useCallback(async () => {
    setStatus('pending');
    setError(false);
    try {
      if (!(await isOnline())) {
        setStatus('error');
        setError(true);
        return;
      }
      setWaves(await listWaves());
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const react = useCallback(async (id: string, emoji: string) => {
    try {
      const updated = await reactToWave(id, { emoji });
      setWaves((prev) => prev.map((wave) => (wave.id === id ? updated : wave)));
    } catch {
      setError(true);
    }
  }, []);

  const remove = useCallback(async (id: string) => {
    try {
      await deleteWave(id);
      setWaves((prev) => prev.filter((wave) => wave.id !== id));
    } catch {
      setError(true);
    }
  }, []);

  return { waves, status, error, react, remove, refresh: load };
}