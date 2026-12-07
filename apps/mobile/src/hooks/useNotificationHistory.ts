import { useEffect, useState } from 'react';
import { isOnline } from '~/services/api-client';

export interface NotificationEntry {
  id: string;
  label: string;
  at: string;
}

/**
 * Local notification history. The server pushes only generic payloads, so this
 * list can never show message content. Rows are held in memory for the session.
 */
export function useNotificationHistory(): { entries: NotificationEntry[]; offline: boolean } {
  const [entries, setEntries] = useState<NotificationEntry[]>([]);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    void isOnline().then((online) => {
      if (active) setOffline(!online);
    });
    const timer = setInterval(() => {
      void isOnline().then((online) => {
        if (active) setOffline(!online);
      });
    }, 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return { entries, offline };
}