/**
 * Call detail. REST lifecycle (accept / reject / end) is real and always
 * available. Live WebRTC audio only runs when the root layout successfully wired
 * `configureCallSession` — when it did not, this screen says so instead of
 * pretending that audio is flowing.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  CallActionButton,
  ContactAvatar,
  EmptyState,
  EncryptedBadge,
  ErrorState,
  PrivacyIndicator,
  formatDuration,
} from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, routeParam, useResource } from '../_layout';
import { getMe } from '~/services/auth';
import { listContacts } from '~/services/contacts';
import { acceptCall, callHistory, endCall, rejectCall } from '~/services/calls';
import { CallSession, getCallSessionDeps, type CallSnapshot } from '~/features/calls/session';
import { errorMessage } from '~/services/api-client';
import { isEnabled } from '@hushh/config';
import type { Call } from '@hushh/contracts';

export default function CallRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams();
  const callId = routeParam(params.id);

  const calls = useResource(['call-history'], callHistory);
  const contacts = useResource(['contacts'], listContacts);
  const me = useResource(['me'], getMe);

  const call: Call | undefined = useMemo(
    () => calls.data?.find((candidate) => candidate.id === callId),
    [calls.data, callId],
  );
  const peerId = call ? (call.callerId === me.data?.id ? call.calleeId : call.callerId) : undefined;
  const peer = useMemo(
    () => contacts.data?.find((contact) => contact.userId === peerId || contact.id === peerId),
    [contacts.data, peerId],
  );

  const [acting, setActing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [snapshot, setSnapshot] = useState<CallSnapshot | null>(null);
  const sessionRef = useRef<CallSession | null>(null);

  // A live session exists only when the crypto adapter was available at boot.
  const liveDeps = getCallSessionDeps();

  useEffect(() => {
    if (!call || !peerId || !liveDeps) return;
    const session = new CallSession(liveDeps);
    sessionRef.current = session;
    const unsubscribe = session.subscribe(setSnapshot);
    const info = {
      callId: call.id,
      peerId,
      peerName: peer?.displayName,
      fingerprint: call.peerFingerprint ?? undefined,
    };
    if (call.direction === 'outgoing' && call.status === 'ringing') void session.startOutgoing(info);
    else if (call.status === 'ringing') void session.receiveIncoming(info);
    return () => {
      unsubscribe();
      session.destroy();
      sessionRef.current = null;
    };
  }, [call?.id, call?.direction, call?.status, peerId, peer?.displayName, liveDeps]);

  // A real, visible timer for a connected call.
  useEffect(() => {
    const active = call?.status === 'connected' && !call.endedAt;
    if (!active) return;
    const startedAt = call?.connectedAt ? new Date(call.connectedAt).getTime() : Date.now();
    const tick = (): void => setSeconds(Math.max(0, Math.round((Date.now() - startedAt) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [call?.status, call?.connectedAt, call?.endedAt]);

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setActing(true);
    setNotice(null);
    try {
      await action();
      calls.reload();
      router.back();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setActing(false);
    }
  };

  if (calls.loading || contacts.loading || me.loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <LoadingBlock rows={3} />
      </View>
    );
  }

  if (calls.offline || contacts.offline || me.offline) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <ErrorState offline message="You are offline. The call record cannot be loaded." onRetry={() => {
          calls.reload();
          contacts.reload();
          me.reload();
        }} />
      </View>
    );
  }

  if (!call) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          title="call not found"
          message="This call is not in this device's history. It may have expired or belong to another account."
          actionLabel="back"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  const ringing = call.status === 'ringing';
  const ended = call.status === 'ended' || call.status === 'missed' || call.status === 'declined' || call.status === 'failed';
  const liveState = snapshot?.state ?? 'idle';
  const liveConnected = liveState === 'connected';

  const liveNotice = liveDeps
    ? snapshot?.error
      ? `Live audio: ${snapshot.error}`
      : snapshot
        ? `WebRTC: ${liveState} · quality ${snapshot.quality} · signaling ${snapshot.signaling}`
        : ''
    : 'Live audio is not available on this build: the crypto adapter did not initialise, so only the call record above is real.';

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <View style={styles.identity}>
        <ContactAvatar
          displayName={peer?.displayName ?? 'unknown caller'}
          size={96}
          verified={peer?.verified ?? false}
          availability="available"
        />
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography.title, color: theme.colors.textPrimary, marginTop: 12 }}
        >
          {peer?.displayName ?? (call.direction === 'outgoing' ? 'calling…' : 'incoming call')}
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {ended
            ? `${call.status}${call.endReason ? ` · ${call.endReason}` : ''}`
            : liveConnected
              ? formatDuration(seconds * 1000)
              : call.status}
        </Text>
        <View style={styles.badgeRow}>
          <EncryptedBadge verified={call.identityVerified} size="md" />
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            {call.identityVerified ? 'identity verified for this call' : 'identity not verified'}
          </Text>
        </View>
      </View>

      <PrivacyIndicator
        visible={Boolean(ringing || liveConnected)}
        label={liveConnected ? 'encrypted audio' : 'connecting'}
        variant={liveConnected ? 'transmitting' : 'recording'}
      />

      <NoticeBanner text={notice ?? liveNotice} tone={notice ? 'warn' : 'info'} />

      {!isEnabled('FEATURE_CALLS') ? (
        <NoticeBanner text="Calling is gated by the FEATURE_CALLS rollout state." tone="warn" />
      ) : null}

      <View style={styles.actions}>
        {ringing && call.direction === 'incoming' ? (
          <CallActionButton
            kind="answer"
            label="answer"
            testID="call-answer"
            onPress={() => {
              void run(async () => {
                await acceptCall(call.id, {});
                if (sessionRef.current) await sessionRef.current.accept();
              });
            }}
          />
        ) : null}

        {ringing || liveConnected ? (
          <>
            <CallActionButton
              kind="mute"
              active={snapshot?.muted ?? false}
              onPress={() => {
                void sessionRef.current?.setMuted(!(snapshot?.muted ?? false));
              }}
            />
            <CallActionButton
              kind="speaker"
              active={snapshot?.speakerOn ?? false}
              onPress={() => {
                void sessionRef.current?.toggleSpeaker();
              }}
            />
            {call.direction === 'incoming' && ringing ? (
              <CallActionButton
                kind="end"
                label="decline"
                onPress={() => {
                  void (async () => {
                    await sessionRef.current?.reject();
                    await run(async () => rejectCall(call.id, 'rejected'));
                  })();
                }}
              />
            ) : (
              <CallActionButton
                kind="end"
                onPress={() => {
                  void (async () => {
                    if (sessionRef.current) await sessionRef.current.end('normal');
                    else await run(async () => endCall(call.id, 'normal'));
                  })();
                }}
              />
            )}
          </>
        ) : null}

        {ended ? (
          <View style={styles.endedActions}>
            <CallActionButton
              kind="reply"
              label="reply with a voice drop"
              onPress={() => {
                if (peer) router.push(`/conversation/${peer.id}?record=1`);
              }}
            />
          </View>
        ) : null}
      </View>

      {acting ? (
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          updating the call record…
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, gap: 16, justifyContent: 'space-between' },
  identity: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18, paddingBottom: 24 },
  endedActions: { flexDirection: 'row', gap: 12 },
});