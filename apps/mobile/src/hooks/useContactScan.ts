import { useCallback, useState } from 'react';
import { parseTrustQr } from '@hushh/crypto';
import { requestContact, listContacts } from '~/services/contacts';

export interface ScanResult {
  userId: string;
  username: string;
  displayName: string;
  fingerprint: string;
  verified: boolean;
  fingerprintChanged: boolean;
}

export interface ContactScan {
  result: ScanResult | null;
  error: string | null;
  start: (raw: string) => Promise<void>;
  reset: () => void;
}

/**
 * Validates a scanned payload strictly and sends a contact request. Unknown or
 * tampered payloads are rejected, never partially accepted. `parseTrustQr`
 * guarantees only the identity fields; display-only values are read from the
 * raw JSON and are never used for security decisions.
 */
export function useContactScan(): ContactScan {
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(async (raw: string) => {
    setError(null);
    try {
      const payload = parseTrustQr(raw);
      await requestContact({ qrPayload: raw });

      const existing = await listContacts();
      const known = existing.find((contact) => contact.userId === payload.userId);
      const rawParsed = JSON.parse(raw) as { username?: string; displayName?: string };

      setResult({
        userId: payload.userId,
        username: rawParsed.username ?? '',
        displayName: payload.displayName ?? rawParsed.displayName ?? payload.userId,
        fingerprint: payload.fingerprint,
        verified: known?.verified ?? false,
        fingerprintChanged: known?.fingerprintChanged ?? false,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'this is not a HUSHH contact code');
      setResult(null);
    }
  }, []);

  const reset = useCallback(() => {
    setResult(null);
    setError(null);
  }, []);

  return { result, error, start, reset };
}