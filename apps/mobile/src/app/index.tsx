import React from 'react';
import { Redirect } from 'expo-router';
import { hasCompletedOnboarding, useSession } from '~/hooks/useAuth';
import { LoadingSkeleton } from '~/components';

/**
 * Entry gate: onboard first, then authenticate, then the tabs.
 * Every unauthenticated path leads to a real screen — no dead buttons.
 */
export default function IndexRoute(): React.ReactElement {
  const { ready, signedIn } = useSession();
  if (!ready) return <LoadingSkeleton width="100%" height={64} />;
  if (!hasCompletedOnboarding()) return <Redirect href="/welcome" />;
  if (!signedIn) return <Redirect href="/sign-in" />;
  return <Redirect href="/(main)/home" />;
}