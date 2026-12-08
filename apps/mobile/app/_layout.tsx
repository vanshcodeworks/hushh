/**
 * Root layout: providers, status bar, notification handler, deep links and the
 * auth gate for every route in the app.
 *
 * Shared route helpers (`useResource`, `AsyncBody`, `LoadingBlock`, `NoticeBanner`,
 * `unavailableMessage`) are exported from this file so that every screen renders
 * the same loading / offline / error / empty states and the same honest
 * "not available yet" copy without duplicating code in each route file.
 */
// Must be first: Hermes has no WebCrypto global; @hushh/crypto (via @noble/*)
// needs crypto.getRandomValues for key generation or account creation throws.
import 'react-native-get-random-values';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as Network from 'expo-network';
import { stateOf } from '@hushh/config';
import type { FeatureFlag } from '@hushh/contracts';
import { EmptyState, ErrorState, LoadingSkeleton } from '~/components';
import { ThemeProvider, useTheme } from '~/theme';
import { errorCode, errorMessage, isOnline } from '~/services/api-client';
import { getMe } from '~/services/auth';
import { endCall, startCall } from '~/services/calls';
import { configureCallSession, getCallSessionDeps } from '~/features/calls/session';
import { listContacts } from '~/services/contacts';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { getPreKeyBundle } from '~/services/devices';
import { flushOutbox } from '~/services/outbox';
import { realtime } from '~/services/realtime';
import { configureNotifications } from '~/services/notifications';
import { notificationResponseKey, routeForNotification } from '~/services/notification-actions';
import { pushEmptyWidgets, pushWidgetSnapshots, startWidgetSync } from '~/widgets/sync';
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

/** Real expo-network state, for screens that let the user inspect it. */
export async function describeNetwork(): Promise<string> {
  try {
    const state = await Network.getNetworkStateAsync();
    return `connected ${state.isConnected === true} · internet reachable ${state.isInternetReachable !== false} · ${state.type}`;
  } catch {
    return 'network state unavailable';
  }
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

/** Short honest copy for anything not shipped yet. Never a dead button. */
export function unavailableMessage(flag: FeatureFlag, feature: string): string {
  void flag;
  return `${feature} isn't live yet.`;
}

/**
 * True only when @hushh/crypto exposes an adapter. Everything that touches
 * plaintext audio (recording, capsules, waves) depends on this, so screens ask
 * rather than assume.
 */
export function isCryptoAvailable(): boolean {
  try {
    getCryptoAdapter();
    return true;
  } catch {
    return false;
  }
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
  const color = tone === 'warn' ? theme.colors.error : theme.colors.secondary;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.notice, { borderColor: color, backgroundColor: theme.colors.surface }]}
    >
      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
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

export function routeFromHushhUrl(url: string): string | null {
  const match = /^hushh:\/\/([^?#]+)/.exec(url) ?? /^hushh:([^?#]+)/.exec(url);
  const raw = match?.[1];
  if (!raw) return null;
  const parts = raw
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const [head, action, id] = parts;
  if (!head) return null;
  switch (head.toLowerCase()) {
    case 'call-user':
      // Widget/notification "call this person" intent: id is a USER id, so we
      // start a fresh call and route to the new call id (handled in the
      // deep-link effect below) instead of /call/{userId} (call not found).
      return id ? `hushh-call-user:${encodeURIComponent(id)}` : null;
    case CALL_PATH:
      return id ? `/call/${encodeURIComponent(id)}` : null;
    case DROP_PATH:
      return id ? `/conversation/${encodeURIComponent(id)}?dropId=${encodeURIComponent(id)}` : null;
    case 'presence':
      // PresenceWidget "Profile" button: availability is edited on the
      // profile/home screens; this is the honest fallback when the
      // in-process presence:cycle tap cannot be delivered.
      return '/(main)/profile';
    case 'widget': {
      // hushh://widget/play/:dropId and hushh://widget/record/:contactId.
      // Bare targets (no id) come from widgets rendered without a selected
      // contact/message and open the generic screen that owns the choice.
      const kind = (action ?? '').toLowerCase();
      if (kind === 'play')
        return id ? `/conversation/${encodeURIComponent(id)}?dropId=${encodeURIComponent(id)}` : '/(main)/drops';
      if (kind === 'record') return id ? `/conversation/${encodeURIComponent(id)}?fromWidget=1` : '/(main)/circle';
      // Reply primes the recorder for that conversation (same ?record=1
      // convention the conversation screen checks for a voice reply).
      if (kind === 'reply') return id ? `/conversation/${encodeURIComponent(id)}?record=1&replyTo=${encodeURIComponent(id)}` : '/(main)/drops';
      return null;
    }
    default:
      return null;
  }
}

/**
 * Map a push payload's data ({ kind, opaqueId }) onto an in-app route,
 * honouring quick actions ("Reply with voice" / "Call back") when the tap
 * carried one. The mapping itself lives in `~/services/notification-actions`.
 */
function routeFromPushData(data: unknown, actionIdentifier?: string | null): string | null {
  return routeForNotification(data, actionIdentifier);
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

const onboardingListeners = new Set<() => void>();

/**
 * Called by the last onboarding step. Without this the auth gate would keep the
 * onboarding stack open even though onboarding is finished.
 */
export function notifyOnboardingComplete(): void {
  for (const listener of onboardingListeners) listener();
}

function useAuthState(): AuthState {
  const [state, setState] = useState<AuthState>({
    ready: false,
    authed: false,
    onboarded: false,
    unlocked: false,
  });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    void hydrateTokens();
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const onboarded = await isOnboardingComplete();
      if (!alive) return;
      const authed = Boolean(getAccessToken());
      if (alive) setState({ ready: true, authed, onboarded, unlocked: authed && onboarded });
    })();
    return () => {
      alive = false;
    };
  }, [revision]);

  useEffect(() => {
    const listener = (): void => setRevision((value) => value + 1);
    onboardingListeners.add(listener);
    return () => {
      onboardingListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    const unsubscribeTokens = subscribeTokens(() => {
      setState((current) => ({ ...current, authed: Boolean(getAccessToken()) }));
    });
    const unsubscribeAuthLost = onAuthLost(() => {
      // The widgets must not keep rendering the previous session's contacts.
      void pushEmptyWidgets();
      setState((current) => ({ ...current, authed: false }));
    });
    return () => {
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
        <Stack.Screen name="pings" />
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
      // Widgets are pushed once the outbox flush has finished, whether it succeeded or
      // not: a sent Drop changes the inbox snapshot, and a failed flush leaves the previous
      // snapshot in place rather than lying about what was delivered.
      void flushOutbox().finally(() => {
        void pushWidgetSnapshots();
      });
      bootstrapCallSession();
    } else {
      realtime.stop();
    }
  }, [ready, authed]);

  // Home-screen widgets. `startWidgetSync` re-pushes the snapshots on realtime events and
  // on every foreground transition, for as long as the app process is alive. It is the only
  // thing that keeps the widgets from showing the empty placeholder forever
  // (see `src/widgets/sync.ts` and docs/architecture/ANDROID_NATIVE_ARCHITECTURE.md).
  useEffect(() => {
    if (!ready || !authed) return;
    return startWidgetSync();
  }, [ready, authed]);

  // Deep links: hushh://call/:id, hushh://drop/:id,
  // hushh://widget/play/:id, hushh://widget/record/:contactId.
  useEffect(() => {
    if (!ready) return;
    const open = (url: string | null): void => {
      if (!url || !unlocked) return;
      const route = routeFromHushhUrl(url);
      if (!route) return;
      if (route.startsWith('hushh-call-user:')) {
        const userId = decodeURIComponent(route.slice('hushh-call-user:'.length));
        void startCall({ calleeId: userId })
          .then((call) => router.push(`/call/${call.id}`))
          .catch(() => undefined);
        return;
      }
      router.push(route);
    };
    void Linking.getInitialURL().then(open);
    const subscription = Linking.addEventListener('url', (event) => open(event.url));
    return () => subscription.remove();
  }, [ready, unlocked, router]);

  // Push taps: route by payload kind instead of dropping the user at the root.
  // The identifier set dedupes the cold-start response, which both
  // getLastNotificationResponseAsync and the live listener can deliver.
  useEffect(() => {
    if (!ready || !unlocked) return;
    const handled = new Set<string>();
    const openResponse = (identifier: string, data: unknown, actionIdentifier?: string | null): void => {
      const key = notificationResponseKey(identifier, actionIdentifier);
      if (handled.has(key)) return;
      handled.add(key);
      const route = routeFromPushData(data, actionIdentifier);
      if (route) router.push(route);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      openResponse(
        response.notification.request.identifier,
        response.notification.request.content.data,
        response.actionIdentifier,
      );
    });
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) {
        openResponse(
          response.notification.request.identifier,
          response.notification.request.content.data,
          response.actionIdentifier,
        );
      }
    });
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
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <AuthGate />
            <ThemedStatusBar />
          </ThemeProvider>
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
  loading: { gap: 12, padding: 20 },
  notice: { borderWidth: 1, borderRadius: 16, padding: 12 },
});