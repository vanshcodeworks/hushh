/**
 * Walkie: hold-to-talk over a live session.
 *
 * The rollout state is read from @hushh/config, never assumed. Walkie's live
 * low-latency session and its delivery job are not implemented in this build, so
 * the screen says that plainly — and then does the part that IS real: a genuine
 * hold-to-talk Ping, recorded, encrypted on this device and queued in the
 * offline-safe outbox. Pings are only ever labelled with their true queue
 * state, so a queued ping is never shown as delivered.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { stateOf } from '@hushh/config';
import {
  ContactAvatar,
  EmptyState,
  ErrorState,
  PrivacyIndicator,
  RecordingIndicator,
  VoiceButton,
} from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, routeParam, unavailableMessage, useResource } from './_layout';
import { startCall } from '~/services/calls';
import { listContacts } from '~/services/contacts';
import { deliveryLabel, listUnsent } from '~/services/outbox';
import { errorMessage } from '~/services/api-client';
import {
  PING_DEFAULT_EXPIRY_MS,
  PING_MAX_MS,
  PING_MIN_MS,
  sendVoiceMessage,
  useVoiceRecorder,
  type EncryptedAudio,
} from '~/features/voice-send';
import type { Contact } from '@hushh/contracts';

interface Notice {
  text: string;
  tone: 'info' | 'warn';
}

export default function WalkieRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const contacts = useResource(['contacts'], listContacts);
  const unsent = useResource(['outbox', 'unsent'], listUnsent);

  const params = useLocalSearchParams();
  const walkieState = stateOf('FEATURE_WALKIE');
  const available = walkieState === 'available';

  const [recipientId, setRecipientId] = useState(routeParam(params.contactId));
  const [expireHour, setExpireHour] = useState(false);
  const [calling, setCalling] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const list = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);
  const recipient = useMemo(
    () => list.find((contact) => contact.userId === recipientId) ?? null,
    [list, recipientId],
  );
  const pendingPings = useMemo(
    () => (unsent.data ?? []).filter((row) => row.kind === 'ping'),
    [unsent.data],
  );

  const onCaptured = useCallback(
    async (recording: EncryptedAudio): Promise<void> => {
      if (!recipient) {
        setNotice({ text: 'Choose who you are talking to first.', tone: 'warn' });
        return;
      }
      setSending(true);
      try {
        const outcome = await sendVoiceMessage(recording, {
          kind: 'ping',
          recipientId: recipient.userId,
          expiresAt: expireHour ? new Date(Date.now() + PING_DEFAULT_EXPIRY_MS).toISOString() : undefined,
        });
        setNotice({
          text: outcome.queued
            ? `Ping to ${recipient.displayName} queued on this device — ${outcome.label}.`
            : `Ping to ${recipient.displayName} ${outcome.label.toLowerCase()}.`,
          tone: 'info',
        });
        unsent.reload();
      } catch (cause) {
        setNotice({ text: errorMessage(cause), tone: 'warn' });
      } finally {
        setSending(false);
      }
    },
    [expireHour, recipient, unsent],
  );

  const recorder = useVoiceRecorder({
    recipientIds: () => (recipient ? [recipient.userId] : []),
    flag: 'FEATURE_PINGS',
    featureName: 'Pings',
    minMs: PING_MIN_MS,
    maxMs: PING_MAX_MS,
    label: 'A ping',
    onCaptured,
  });

  const noticeText = recorder.notice ?? notice?.text ?? '';
  const noticeTone = recorder.notice ? 'warn' : (notice?.tone ?? 'info');
  const busy = sending || calling;

  const startCallWith = async (contact: Contact): Promise<void> => {
    setCalling(true);
    setNotice(null);
    try {
      const call = await startCall({ calleeId: contact.userId });
      router.push(`/call/${call.id}`);
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setCalling(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
        >
          walkie
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          rollout state: {walkieState}
        </Text>

        <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {available ? 'walkie is live' : 'the live session is not implemented yet'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            {available
              ? 'Hold the record button in a conversation for the same hands-free flow; Walkie adds a persistent low-latency session on top of it.'
              : `${unavailableMessage('FEATURE_WALKIE', 'Walkie')} No microphone session is started here. What does work is a real hold-to-talk Ping: 2–10 seconds, encrypted on this device, queued and sent on reconnect when you are offline.`}
          </Text>
        </View>

        <NoticeBanner text={noticeText} tone={noticeTone} />

        {/* ---- Hold-to-talk ping ---- */}
        <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
            hold to talk
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="choose who you are talking to"
            disabled={busy}
            onPress={() => router.push('/(main)/circle')}
            style={[styles.row, { borderColor: theme.colors.border }]}
          >
            {recipient ? (
              <ContactAvatar displayName={recipient.displayName} size={36} verified={recipient.verified} />
            ) : (
              <View style={[styles.dot, { borderColor: theme.colors.border }]} />
            )}
            <View style={styles.rowText}>
              <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                {recipient?.displayName ?? 'choose a contact below'}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {recipient
                  ? `@${recipient.username} · encrypted for their devices`
                  : 'tap a contact in the list below to aim the mic'}
              </Text>
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="expire this ping after one hour"
            accessibilityState={{ checked: expireHour }}
            disabled={busy}
            onPress={() => setExpireHour((value) => !value)}
            style={styles.toggleRow}
          >
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: expireHour ? theme.colors.accent : theme.colors.border,
                  backgroundColor: expireHour ? theme.colors.accent : 'transparent',
                },
              ]}
            />
            <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textPrimary, flex: 1 }}>
              expire after 1 hour
            </Text>
          </Pressable>

          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            Hold the mic and talk; release to send. {Math.round(PING_MIN_MS / 1000)}–{Math.round(PING_MAX_MS / 1000)}{' '}
            seconds. Long-press to lock the recording hands-free, then tap send.
          </Text>

          <PrivacyIndicator visible={recorder.state !== 'idle'} label="recording ping" />
          {recorder.micBlocked ? (
            <NoticeBanner
              tone="warn"
              text="Microphone access is blocked in system settings. Open HUSHH settings to change it; recording stays disabled until you do."
            />
          ) : null}
          <RecordingIndicator visible={recorder.state !== 'idle'} durationMs={recorder.durationMs} levels={recorder.levels} />

          <View style={styles.recorder}>
            <VoiceButton
              state={recorder.state}
              durationMs={recorder.durationMs}
              accessibilityLabel={
                recipient ? `hold to send a ping to ${recipient.displayName}` : 'choose a contact first'
              }
              onPressIn={() => {
                if (!recipient) {
                  setNotice({
                    text: 'Pick a contact below to aim the mic — a take recorded with nobody to encrypt it for cannot be saved.',
                    tone: 'warn',
                  });
                  return;
                }
                void recorder.start();
              }}
              onPressOut={() => {
                void recorder.send();
              }}
              onLongPress={recorder.lock}
              onCancel={recorder.cancel}
            />
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="send the recorded ping"
            disabled={busy || recorder.state === 'idle' || !recipient}
            onPress={() => {
              void recorder.send();
            }}
            style={[
              styles.primary,
              {
                borderColor: theme.colors.accent,
                opacity: busy || recorder.state === 'idle' || !recipient ? 0.45 : 1,
              },
            ]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
              {recorder.sending ? 'encrypting…' : 'send ping'}
            </Text>
          </Pressable>
          {!recipient ? (
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              Pick a contact below to aim the mic.
            </Text>
          ) : null}
        </View>

        {/* ---- Queued pings: honest state ---- */}
        {pendingPings.length > 0 ? (
          <View style={[styles.panel, { borderColor: theme.colors.secondary, backgroundColor: theme.colors.surface }]}>
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              waiting to send
            </Text>
            {pendingPings.map((row) => (
              <View key={row.id} style={styles.pendingRow}>
                <Text
                  allowFontScaling
                  style={{ ...theme.typography.caption, color: theme.colors.textPrimary, flex: 1 }}
                >
                  ping · {deliveryLabel(row)}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {row.attempts} attempt{row.attempts === 1 ? '' : 's'}
                </Text>
              </View>
            ))}
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              Queued pings leave this device only after the server accepts them. Nothing here is delivered yet.
            </Text>
          </View>
        ) : null}

        {/* ---- Contacts: aim the mic, or fall back to a real call ---- */}
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          talk to
        </Text>

        {contacts.loading ? <LoadingBlock rows={3} /> : null}
        {!contacts.loading && contacts.offline ? (
          <ErrorState offline message="You are offline. Your circle cannot be loaded right now." onRetry={contacts.reload} />
        ) : null}
        {!contacts.loading && !contacts.offline && contacts.error ? (
          <ErrorState message={contacts.error} onRetry={contacts.reload} />
        ) : null}
        {!contacts.loading && !contacts.offline && !contacts.error && list.length === 0 ? (
          <EmptyState
            title="no one to talk to"
            message="Add a contact, then use an encrypted call or a private room until Walkie ships."
            actionLabel="open circle"
            onAction={() => router.push('/(main)/circle')}
          />
        ) : null}

        {list.map((contact) => (
          <View
            key={contact.id}
            style={[
              styles.row,
              {
                borderColor: recipient?.id === contact.id ? theme.colors.accent : theme.colors.border,
                backgroundColor: theme.colors.surface,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`aim the mic at ${contact.displayName}`}
              accessibilityState={{ selected: recipient?.id === contact.id }}
              disabled={busy}
              onPress={() => {
                setRecipientId(contact.userId);
                setNotice(null);
              }}
              style={styles.rowMain}
            >
              <ContactAvatar displayName={contact.displayName} size={44} verified={contact.verified} />
              <View style={styles.rowText}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                  {contact.displayName}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {recipient?.id === contact.id ? 'mic aimed here' : 'ping target'}
                </Text>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`call ${contact.displayName} instead of walkie`}
              disabled={busy}
              onPress={() => void startCallWith(contact)}
              style={styles.rowAction}
            >
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
                call
              </Text>
            </Pressable>
          </View>
        ))}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="open private rooms"
          onPress={() => router.push('/rooms')}
          style={[styles.alt, { borderColor: theme.colors.secondary }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.secondary }}>
            open private rooms ({stateOf('FEATURE_PRIVATE_ROOMS')})
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { padding: 20, gap: 12, flexGrow: 1 },
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowText: { flex: 1, gap: 2 },
  rowAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  dot: { width: 36, height: 36, borderRadius: 999, borderWidth: 1 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  checkbox: { width: 20, height: 20, borderRadius: 6, borderWidth: 2 },
  recorder: { alignItems: 'center', paddingVertical: 4 },
  primary: { borderWidth: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  alt: { borderWidth: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
});