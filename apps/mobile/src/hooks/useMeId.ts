import { useEffect, useState } from 'react';
import { getMe } from '~/services/auth';

/** The signed-in user's id, or null when not authenticated. */
export function useMeId(): string | null {
  const [meId, setMeId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getMe()
      .then((me) => {
        if (active) setMeId(me.id);
      })
      .catch(() => {
        if (active) setMeId(null);
      });
    return () => {
      active = false;
    };
  }, []);

  return meId;
}