import { useCallback, useEffect, useState } from 'react';
import { Share } from 'react-native';
import { getMe } from '~/services/auth';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { isOnline } from '~/services/api-client';

export interface InviteQrState {
  payload: string | null;
  fingerprint: string | null;
  status: 'pending' | 'ready' | 'error';
  error: boolean;
  share: () => Promise<void>;
}

/**
 * Builds a QR payload containing only public identity material. No key material,
 * tokens or audio are ever encoded.
 */
export function useInviteQr(): InviteQrState {
  const [payload, setPayload] = useState<string | null>(null);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [status, setStatus] = useState<InviteQrState['status']>('pending');
  const [error, setError] = useState(false);

  useEffect(() => {
    void (async () => {
      setStatus('pending');
      setError(false);
      try {
        if (!(await isOnline())) {
          setStatus('error');
          setError(true);
          return;
        }
        const [me, adapter] = [await getMe(), getCryptoAdapter()];
        const bundle = await adapter.localBundle();
        setFingerprint(bundle.fingerprint);
        setPayload(
          JSON.stringify({
            v: 1,
            kind: 'hushh-contact',
            userId: me.id,
            username: me.username,
            displayName: me.displayName,
            fingerprint: bundle.fingerprint,
            createdAt: new Date().toISOString(),
          }),
        );
        setStatus('ready');
      } catch {
        setStatus('error');
        setError(true);
      }
    })();
  }, []);

  const share = useCallback(async () => {
    if (!payload) return;
    await Share.share({ message: payload, title: 'HUSHH contact invite' });
  }, [payload]);

  return { payload, fingerprint, status, error, share };
}