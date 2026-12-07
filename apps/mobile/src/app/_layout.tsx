import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Stack } from 'expo-router';
import { ThemeProvider, useTheme } from '~/theme';
import { configureNotifications } from '~/services/notifications';
import { realtime } from '~/services/realtime';
import type { RealtimeEvent } from '@hushh/contracts';
import { useRealtime } from '~/hooks/useRealtime';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 15_000, networkMode: 'offlineFirst' },
  },
});

/**
 * Notification payloads are generic. The payload carries only an opaque id and
 * the Drop kind; message audio is decrypted on the device after the user opens
 * the conversation. No key material or audio is ever present here.
 */
export const NOTIFICATION_HANDLER = configureNotifications;

function StatusAndSync(): React.ReactElement {
  const theme = useTheme();
  const invalidate = (event: RealtimeEvent): void => {
    if (event.type.startsWith('drop.') || event.type.startsWith('contact.')) {
      void queryClient.invalidateQueries({ queryKey: ['drops'] });
    }
  };
  useRealtime(invalidate);
  React.useEffect(() => {
    configureNotifications();
    const unsubscribe = realtime.subscribeStatus(() => undefined);
    return unsubscribe;
  }, []);
  return <StatusBar style={theme.name === 'dark' ? 'light' : 'dark'} />;
}

export default function RootLayout(): React.ReactElement {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <StatusAndSync />
            <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />
          </QueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}