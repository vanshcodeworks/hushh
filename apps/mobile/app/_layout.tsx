/**
 * Root layout: providers, status bar, notification handler, deep links and the
 * auth gate for every route in the app.
 *
 * Shared route helpers (`useResource`, `AsyncBody`, `ScreenFrame`, `NoticeBanner`,
 * `unavailableMessage`) are exported from this file so that every screen renders
 * the same loading / offline / error / empty states and the same honest
 * "not available yet" copy without duplicating code in each route file.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import { stateOf } from '@hushh/config';
import type { FeatureFlag } from '@hushh/contracts';
import { EmptyState, ErrorState, LoadingSkeleton } from '~/components';
import { useTheme } from '~/theme';
import { errorCode, errorMessage, isOnline } from '~/services/api-client';
import { getMe } from '~/services/auth';
import { endCall } from '~/services/calls';
import { configureCallSession, getCallSessionDeps } from '~/features/calls/session';
import { listContacts } from '~/services/contacts';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { getPreKeyBundle } from '~/services/devices';
import { flushOutbox } from '~/services/outbox';
import { realtime } from '~/services/realtime';
import { configureNotifications } from '~/services/notifications';
import {
  getAccessToken,
  getDeviceId,
  hydrateTokens,
  onAuthLost,
  subscribeTokens,
} from '~/services/token-store';

const ONBOARDED_KEY = 'hushh.onboardingComplete';

/* ------------------------------------------------------------------ *
 * Route params
 * ------------------------------------------------------------------ */

/** expo-router hands back `string | string[] | undefined`; screens need one id. */
export function routeParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

/* ------------------------------------------------------------------ *
 * Network + data loading
 * ------------------------------------------------------------------ */

/** Polls expo-network so every screen can report an absent network honestly. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    let alive = true;
    const check = (): void => {
      void isOnline().then((value) => {
        if (alive) setOnline(value);
      });
    };
    check();
    const timer = setInterval(check, 5_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  return online;
}

export interface Resource<T> {
  loading: boolean;
  error: string | null;
  offline: boolean;
  data: T | undefined;
  reload: () => void;
}

/**
 * One data-loading contract for every screen. Loading, offline and failure all
 * surface through this object; a queued/offline request is reported as offline,
 * never as "no data".
 */
export function useResource<T>(key: readonly unknown[], loader: () => Promise<T>): Resource<T> {
  const online = useOnline();
  const query = useQuery<T>({
    queryKey: [...key],
    queryFn: loader,
    retry: 1,
    staleTime: 15_000,
    networkMode: 'offlineFirst',
  });
  const error = query.isError ? errorMessage(query.error) : null;
  const offline = !online || errorCode(query.error) === 'OFFLINE';
  return {
    loading: query.isPending && query.isFetching,
    error: offline ? null : error,
    offline,
    data: query.data,
    reload: () => {
      void query.refetch();
    },
  };
}

/* ------------------------------------------------------------------ *
 * Shared screen chrome
 * ------------------------------------------------------------------ */

export function LoadingBlock({ rows = 3 }: { rows?: number }): React.ReactElement {
  return (
    <View accessibilityLabel="loading" style={styles.loading}>
      {Array.from({ length: rows }, (_unused, index) => (
        <LoadingSkeleton key={index} height={72} radius={20} />
      ))}
    </View>
  );
}

export interface ScreenFrameProps {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
}

/** Themed background, safe-area padding and a single header row per screen. */
export function ScreenFrame({
  title,
  subtitle,
  right,
  children,
  scroll = true,
  contentStyle,
}: ScreenFrameProps): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const header = (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );

  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.scrollContent, contentStyle]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.plainContent, contentStyle]}>{children}</View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <View style={styles.headerRow}>{header}</View>
      {body}
      <View style={{ height: insets.bottom }} />
    </View>
  );
}

export interface AsyncBodyProps<T> {
  resource: Resource<T>;
  children: (data: T) => React.ReactNode;
  offlineMessage?: string;
  emptyTitle?: string;
  emptyMessage?: string;
}

/** Renders exactly one of loading / offline / error / content. */
export function AsyncBody<T>({
  resource,
  children,
  offlineMessage = 'You are offline. HUSHH cannot reach the server right now.',
  emptyTitle = 'Nothing here',
  emptyMessage = 'There is nothing to show yet.',
}: AsyncBodyProps<T>): React.ReactElement {
  if (resource.loading) return <LoadingBlock />;
  if (resource.offline) {
    return <ErrorState offline message={offlineMessage} retryLabel="retry" onRetry={resource.reload} />;
  }
  if (resource.error) {
    return <ErrorState message={resource.error} retryLabel="retry" onRetry={resource.reload} />;
  }
  if (resource.data === undefined) {
    return <EmptyState title={emptyTitle} message={emptyMessage} />;
  }
  return <>{children(resource.data)}</>;
}

/* ------------------------------------------------------------------ *
 * Feature-flag honesty
 * ------------------------------------------------------------------ */

/** Honest copy for anything that is not shipped yet. Never a dead button. */
export function unavailableMessage(flag: FeatureFlag, feature: string): string {
  return `${feature} is not available yet. Rollout state for ${flag}: ${stateOf(flag)}.`;
}

export function NoticeBanner({
  text,
  tone = 'info',
}: {
  text: string;
  tone?: 'info' | 'warn';
}): React.ReactElement | null {
  const theme = useTheme();
  if (!text) return null;
  const color = tone === 'warn' ? theme.colors.danger : theme.colors.secondary;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.notice, { borderColor: color, backgroundColor: theme.colors.surface }]}
    >
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textPrimary }}>
        {text}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Deep links
 * ------------------------------------------------------------------ */

const CALL_PATH = 'call';
const DROP_PATH = 'drop';

function routeFromHushhUrl(url: string): string | null {
  const match = /^hushh:\/\/([^?#]+)/.exec(url) ?? /^hushh:([^?#]+)/.exec(url);
  const raw = match?.[1];
  if (!raw) return null;
  const parts = raw
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const [head, action, id] = parts;
  if (!head || !id) return null;
  switch (head.toLowerCase()) {
    case CALL_PATH:
      return `/call/${encodeURIComponent(id)}`;
    case DROP_PATH:
      return `/conversation/${encodeURIComponent(id)}`;
    case 'widget': {
      // hushh://widget/play/:dropId and hushh://widget/record/:contactId
      const kind = (action ?? '').toLowerCase();
      if (kind === 'play') return `/conversation/${encodeURIComponent(id)}`;
      if (kind === 'record') return `/conversation/${encodeURIComponent(id)}?fromWidget=1`;
      return null;
    }
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ *
 * Call session bootstrap (real deps, guarded)
 * ------------------------------------------------------------------ */

/**
 * Wires the real WebRTC/signaling session once an access token exists. If
 * @hushh/crypto does not expose an adapter in this build the call session stays
 * unconfigured and the call screen reports that honestly instead of faking audio.
 */
function bootstrapCallSession(): void {
  if (getCallSessionDeps()) return;
  try {
    configureCallSession({
      getAccessToken: async () => {
        const token = getAccessToken();
        if (!token) throw new Error('No access token available');
        return token;
      },
      getLocalUserId: async () => (await getMe()).id,
      getLocalDeviceId: () => getDeviceId(),
      crypto: getCryptoAdapter(),
      getVerifiedPeer: async (peerId: string) => {
        const contacts = await listContacts();
        const contact = contacts.find((candidate) => candidate.userId === peerId);
        if (!contact || !contact.verified || !contact.fingerprint || contact.fingerprintChanged) return null;
        const bundle = await getPreKeyBundle(peerId);
        const device = bundle.devices.find((candidate) => candidate.fingerprint === contact.fingerprint);
        if (!device) return null;
        return { userId: peerId, deviceId: device.deviceId, fingerprint: device.fingerprint };
      },
      onCallEnd: async (callId, reason) => {
        await endCall(callId, reason);
      },
    });
  } catch {
    // No crypto adapter in this build: calls remain REST-driven and the Call
    // screen says so instead of pretending media is flowing.
  }
}

/* ------------------------------------------------------------------ *
 * Auth gate
 * ------------------------------------------------------------------ */

interface AuthState {
  ready: boolean;
  authed: boolean;
  onboarded: boolean;
  /** An account *and* a finished onboarding are required to open the app. */
  unlocked: boolean;
}

function useAuthState(): AuthState {
  const [state, setState] = useState<AuthState>({
    ready: false,
    authed: false,
    onboarded: false,
    unlocked: false,
  });

  useEffect(() => {
    let alive = true;
    void (async () => {
      await hydrateTokens();
      if (!alive) return;
      const onboarded = await isOnboardingComplete();
      if (!alive) return;
      const authed = Boolean(getAccessToken());
      setState({ ready: true, authed, onboarded, unlocked: authed && onboarded });
    })();

    const unsubscribeTokens = subscribeTokens(() => {
      setState((current) => ({ ...current, authed: Boolean(getAccessToken()) }));
    });
    const unsubscribeAuthLost = onAuthLost(() => {
      setState((current) => ({ ...current, authed: false }));
    });

    return () => {
      alive = false;
      unsubscribeTokens();
      unsubscribeAuthLost();
    };
  }, []);

  return state;
}

function ThemedStatusBar(): React.ReactElement {
  const theme = useTheme();
  return <StatusBar style={theme.name === 'dark' ? 'light' : 'dark'} />;
}

function AppStack({ unlocked }: { unlocked: boolean }): React.ReactElement {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.background },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Protected guard={!unlocked}>
        <Stack.Screen name="(onboarding)" />
      </Stack.Protected>
      <Stack.Protected guard={unlocked}>
        <Stack.Screen name="(main)" />
        <Stack.Screen name="conversation/[id]" />
        <Stack.Screen name="call/[id]" />
        <Stack.Screen name="walkie" />
        <Stack.Screen name="capsules" />
        <Stack.Screen name="wave" />
        <Stack.Screen name="rooms" />
        <Stack.Screen name="rooms/[id]" />
        <Stack.Screen name="security/index" />
        <Stack.Screen name="settings/index" />
        <Stack.Screen name="contacts/[id]" />
        <Stack.Screen name="qr/index" />
        <Stack.Screen name="scan/index" />
        <Stack.Screen name="notifications" />
      </Stack.Protected>
    </Stack>
  );
}

function AuthGate(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const { ready, authed, unlocked } = useAuthState();

  // One notification handler registration for the whole app.
  useEffect(() => {
    configureNotifications();
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (authed) {
      realtime.start();
      void flushOutbox().catch(() => undefined);
      bootstrapCallSession();
    } else {
      realtime.stop();
    }
  }, [ready, authed]);

  // Deep links: hushh://call/:id, hushh://drop/:id,
  // hushh://widget/play/:id, hushh://widget/record/:contactId.
  useEffect(() => {
    if (!ready) return;
    const open = (url: string | null): void => {
      if (!url || !unlocked) return;
      const route = routeFromHushhUrl(url);
      if (route) router.push(route);
    };
    void Linking.getInitialURL().then(open);
    const subscription = Linking.addEventListener('url', (event) => open(event.url));
    return () => subscription.remove();
  }, [ready, unlocked, router]);

  if (!ready) {
    return (
      <View style={[styles.gate, { backgroundColor: theme.colors.background }]}>
        <LoadingBlock rows={2} />
      </View>
    );
  }

  return <AppStack unlocked={unlocked} />;
}

export default function RootLayout(): React.ReactElement {
  const queryClient = useMemo(() => new QueryClient(), []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AuthGate />
          <ThemedStatusBar />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Onboarding completion is persisted in the secure store; no plaintext flag. */
export async function setOnboardingComplete(): Promise<void> {
  await SecureStore.setItemAsync(ONBOARDED_KEY, '1');
}

export async function isOnboardingComplete(): Promise<boolean> {
  return (await SecureStore.getItemAsync(ONBOARDED_KEY)) === '1';
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  screen: { flex: 1 },
  headerRow: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 4 },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  headerText: { flex: 1, gap: 2 },
  scrollContent: { padding: 20, gap: 16, flexGrow: 1 },
  plainContent: { flex: 1, padding: 20, gap: 16 },
  loading: { gap: 12, padding: 20 },
  notice: { borderWidth: 1, borderRadius: 16, padding: 12 },
});