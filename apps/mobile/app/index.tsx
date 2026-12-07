/**
 * Entry route. Decides once whether the user lands in onboarding or in the app
 * and then replaces itself so it is never part of the back stack.
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { LoadingBlock } from './_layout';
import { isOnboardingComplete } from './_layout';
import { useTheme } from '~/theme';
import { hydrateTokens } from '~/services/token-store';
import { getAccessToken } from '~/services/token-store';

export default function IndexRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const [deciding, setDeciding] = useState(true);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await hydrateTokens();
      if (!alive) return;
      const onboarded = await isOnboardingComplete();
      if (!alive) return;
      const authed = Boolean(getAccessToken());
      setDeciding(false);
      router.replace(authed && onboarded ? '/(main)/home' : '/(onboarding)/welcome');
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.background }}>
      {deciding ? <LoadingBlock rows={2} /> : null}
    </View>
  );
}