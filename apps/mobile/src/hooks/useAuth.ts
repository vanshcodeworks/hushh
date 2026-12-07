import { useEffect, useState } from 'react';
import { getAccessToken, hydrateTokens, subscribeTokens } from '~/services/token-store';

const ONBOARDED_KEY = '@hushh/onboarded';
const onboardingFlag = { value: false };

export function markOnboarded(): void {
  onboardingFlag.value = true;
}

export function hasCompletedOnboarding(): boolean {
  return onboardingFlag.value || getAccessToken() !== null;
}

export function hasSession(): boolean {
  return getAccessToken() !== null;
}

/** Auth gate for routing; re-renders when tokens change or are cleared. */
export function useSession(): { ready: boolean; signedIn: boolean } {
  const [signedIn, setSignedIn] = useState(() => getAccessToken() !== null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void hydrateTokens().then(() => {
      if (!active) return;
      setSignedIn(getAccessToken() !== null);
      setReady(true);
    });
    const unsubscribe = subscribeTokens(() => setSignedIn(getAccessToken() !== null));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return { ready, signedIn };
}
void ONBOARDED_KEY;