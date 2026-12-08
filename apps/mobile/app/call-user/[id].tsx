/**
 * "Call this person" intent route (widget/notification/deep link).
 *
 * The id in the path is a USER id, not a call id. This screen starts a fresh
 * outgoing call and replaces itself with the live call screen. Routing
 * straight to /call/{userId} would land on "call not found" because
 * call/[id] looks the id up in call history.
 */
import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WaveLoading } from '~/components/WaveLoading';
import { useTheme } from '~/theme';
import { startCall } from '~/services/calls';
import { routeParam } from '../_layout';

export default function CallUserRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams();
  const userId = routeParam(params.id);
  const insets = useSafeAreaInsets();
  const startedRef = useRef(false);

  useEffect(() => {
    if (!userId || startedRef.current) return;
    startedRef.current = true;
    void startCall({ calleeId: userId })
      .then((call) => router.replace(`/call/${call.id}`))
      .catch(() => router.replace('/(main)/home'));
  }, [router, userId]);

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        paddingTop: insets.top,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <WaveLoading />
    </View>
  );
}
