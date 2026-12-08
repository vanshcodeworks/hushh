/**
 * Pings and Voicemail.
 *
 * A Ping is a 2–10 second one-tap encrypted note with an optional one-hour
 * expiry. A Voicemail is the same flow pointed at someone whose call was
 * missed: this screen reads the real call history and offers to answer the
 * missed call with a recording.
 *
 * Both ride the offline-safe outbox: a Ping recorded on the subway is queued
 * locally and sent on reconnect, and the list only ever labels a row with its
 * true queue state (`deliveryLabel`), never "sent".
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import {
  ContactAvatar,
  EmptyState,
  ErrorState,
  PrivacyIndicator,
  RecordingIndicator,
  VoiceButton,
  Waveform,
  formatDuration,
} from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useResource } from './_layout';
import { callHistory } from '~/services/calls';
import { listContacts } from '~/services/contacts';
import { listMessages } from '~/services/messages';
import { deliveryLabel, listUnsent } from '~/services/outbox';
import { errorMessage } from '~/services/api-client';
import {
  PING_DEFAULT_EXPIRY_MS,
  PING_MAX_MS,
  PING_MIN_MS,
  VOICEMAIL_MAX_MS,
  VOICEMAIL_MIN_MS,
  sendVoiceMessage,
  useVoiceRecorder,
  type EncryptedAudio,
  type QueuedVoiceKind,
} from '~/features/voice-send';
import type { Contact, Message } from '@hushh/contracts';

interface MissedCall {
  id: string;
  callerId: string;
  status: string;
  endReason: string | null;
  direction: string;
  startedAt: string;
}

/** Anything that rang and was not answered. */
function isMissed(call: MissedCall): boolean {
  if (call.direction !== 'incoming') return false;
  return call.status === 'missed' || call.endReason === 'timeout' || call.endReason === 'busy';
}

type ComposerKind = 'ping' | 'voicemail';

export default function PingsRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();

  const contacts = useResource(['contacts'], listContacts);
  const calls = useResource(['calls', 'history'], callHistory);
  const pings = useResource(['drops', 'pings'], () => listMessages({ kind: 'ping', limit: 100 }));
  const unsent = useResource(['outbox', 'unsent'], listUnsent);

  const [recipientId, setRecipientId] = useState('');
  const [kind, setKind] = useState<ComposerKind>('ping');
  const [expireHour, setExpireHour] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [pendingStart, setPendingStart] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  const circle = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);
  const recipient = useMemo(
    () => circle.find((contact) => contact.userId === recipientId) ?? null,
    [circle, recipientId],
  );
  const missed = useMemo(() => (calls.data ?? []).filter(isMissed).slice(0, 5), [calls.data]);
  const pendingRows = useMemo(
    () => (unsent.data ?? []).filter((row) => row.kind === 'ping' || row.kind === 'voicemail'),
    [unsent.data],
  );
  const pingList = useMemo(() => (pings.data?.items ?? []).slice().reverse(), [pings.data]);

  const minMs = kind === 'ping' ? PING_MIN_MS : VOICEMAIL_MIN_MS;
  const maxMs = kind === 'ping' ? PING_MAX_MS : VOICEMAIL_MAX_MS;

  const onCaptured = useCallback(
    async (recording: EncryptedAudio): Promise<void> => {
      if (!recipient) {
        setNotice({ text: 'Pick a recipient before sending.', tone: 'warn' });
        return;
      }
      const messageKind: QueuedVoiceKind = kind === 'ping' ? 'ping' : 'voicemail';
      setSending(true);
      try {
        const outcome = await sendVoiceMessage(recording, {
          kind: messageKind,
          recipientId: recipient.userId,
          expiresAt:
            kind === 'ping' && expireHour
              ? new Date(Date.now() + PING_DEFAULT_EXPIRY_MS).toISOString()
              : undefined,
        });
        setNotice({
          text: outcome.queued
            ? `${kind === 'ping' ? 'Ping' : 'Voicemail'} queued on this device — ${outcome.label}.`
            : `${kind === 'ping' ? 'Ping' : 'Voicemail'} ${outcome.label.toLowerCase()} to ${recipient.displayName}.`,
          tone: 'info',
        });
        unsent.reload();
        pings.reload();
      } catch (cause) {
        setNotice({ text: errorMessage(cause), tone: 'warn' });
      } finally {
        setSending(false);
      }
    },
    [expireHour, kind, pings, recipient, unsent],
  );

  const recorder = useVoiceRecorder({
    recipientIds: () => (recipient ? [recipient.userId] : []),
    flag: kind === 'ping' ? 'FEATURE_PINGS' : 'FEATURE_VOICEMAIL',
    featureName: kind === 'ping' ? 'Pings' : 'Voicemail',
    minMs,
    maxMs,
    label: kind === 'ping' ? 'A ping' : 'A voicemail',
    onCaptured,
  });

  const busy = sending || recorder.sending;
  const noticeText = recorder.notice ?? notice?.text ?? '';
  const noticeTone = recorder.notice ? 'warn' : (notice?.tone ?? 'info');

  /**
   * Starting a voicemail from the missed-call list changes the kind first, so
   * the start is deferred one render: otherwise the recorder would still hold
   * the previous (ping) duration bounds.
   */
  useEffect(() => {
    if (!pendingStart) return;
    setPendingStart(false);
    void recorder.start();
  }, [pendingStart]);

  const startMissedVoicemail = (contact: Contact): void => {
    setKind('voicemail');
    setRecipientId(contact.userId);
    setSheetOpen(false);
    setNotice({
      text: `Recording a voicemail for the missed call from ${contact.displayName}.`,
      tone: 'info',
    });
    // Deferred by one render so the recorder picks up voicemail duration bounds.
    setPendingStart(true);
  };

  if (contacts.loading || calls.loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <LoadingBlock rows={4} />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
        >
          pings
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          rollout state: {stateOf('FEATURE_PINGS')} · voicemail: {stateOf('FEATURE_VOICEMAIL')}
        </Text>

        <NoticeBanner text={noticeText} tone={noticeTone} />

        {contacts.error ? <ErrorState message={contacts.error} onRetry={contacts.reload} /> : null}
        {calls.error ? <ErrorState message={calls.error} onRetry={calls.reload} /> : null}

        {/* ---- Missed calls: offer a voicemail ---- */}
        <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            missed calls
          </Text>
          {calls.loading ? (
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              loading call history…
            </Text>
          ) : calls.offline ? (
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              Call history needs the network. Reconnect to see who called — recording a voicemail still works, it just
              cannot be delivered until you are back online.
            </Text>
          ) : missed.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
              No missed calls. A voicemail offer appears here when a call is not answered.
            </Text>
          ) : (
            missed.map((call) => {
              const contact = circle.find((candidate) => candidate.userId === call.callerId);
              return (
                <View key={call.id} style={styles.missedRow}>
                  <View style={styles.missedText}>
                    <Text
                      allowFontScaling
                      numberOfLines={1}
                      style={{ ...theme.typography.label, color: theme.colors.textPrimary }}
                    >
                      {contact?.displayName ?? 'unknown caller'}
                    </Text>
                    <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                      {call.status === 'missed' ? 'missed' : (call.endReason ?? call.status)} ·{' '}
                      {new Date(call.startedAt).toLocaleString()}
                      {contact ? '' : ' · not in your circle'}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      contact ? `record a voicemail for ${contact.displayName}` : 'caller is not in your circle'
                    }
                    disabled={!contact || busy}
                    onPress={() => (contact ? startMissedVoicemail(contact) : undefined)}
                    style={[styles.action, { borderColor: theme.colors.border, opacity: contact ? 1 : 0.4 }]}
                  >
                    <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
                      voicemail
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </View>

        {/* ---- Composer ---- */}
        <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <View style={styles.kindRow}>
            {(['ping', 'voicemail'] as ComposerKind[]).map((option) => (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityLabel={`record a ${option}`}
                accessibilityState={{ selected: kind === option }}
                onPress={() => {
                  setKind(option);
                  recorder.clearNotice();
                  setNotice(null);
                }}
                style={[
                  styles.kindChip,
                  {
                    borderColor: kind === option ? theme.colors.accent : theme.colors.border,
                    backgroundColor: kind === option ? theme.colors.elevated : 'transparent',
                  },
                ]}
              >
                <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                  {option}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {option === 'ping' ? '2–10s' : 'up to 60s'}
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="choose a recipient"
            disabled={busy}
            onPress={() => setSheetOpen(true)}
            style={[styles.recipientRow, { borderColor: theme.colors.border }]}
          >
            {recipient ? (
              <ContactAvatar displayName={recipient.displayName} size={36} verified={recipient.verified} />
            ) : (
              <View style={[styles.recipientDot, { borderColor: theme.colors.border }]} />
            )}
            <View style={styles.recipientText}>
              <Text
                allowFontScaling
                numberOfLines={1}
                style={{ ...theme.typography.label, color: theme.colors.textPrimary }}
              >
                {recipient?.displayName ?? 'choose a recipient'}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {recipient ? `@${recipient.username} · encrypted for their devices` : 'only accepted contacts can receive one'}
              </Text>
            </View>
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
              {circle.length} available
            </Text>
          </Pressable>

          {kind === 'ping' ? (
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
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                optional
              </Text>
            </Pressable>
          ) : null}

          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            Hold to record, release to send. {Math.round(minMs / 1000)}–{Math.round(maxMs / 1000)} seconds. The recording
            is encrypted on this device before anything leaves it.
          </Text>

          <PrivacyIndicator
            visible={recorder.state === 'recording' || recorder.state === 'locked'}
            label={kind === 'ping' ? 'recording ping' : 'recording voicemail'}
          />
          {recorder.micBlocked ? (
            <NoticeBanner
              tone="warn"
              text="Microphone access is blocked in system settings. Open HUSHH settings to change it; recording stays disabled until you do."
            />
          ) : null}
          <RecordingIndicator
            visible={recorder.state !== 'idle'}
            durationMs={recorder.durationMs}
            levels={recorder.levels}
          />

          <View style={styles.recorder}>
            <VoiceButton
              state={recorder.state}
              durationMs={recorder.durationMs}
              accessibilityLabel={
                recipient ? `record a ${kind} for ${recipient.displayName}` : 'choose a recipient first'
              }
              onPressIn={() => {
                if (!recipient) {
                  setNotice({
                    text: 'Choose a recipient first — a take recorded with nobody to encrypt it for cannot be saved.',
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
            accessibilityLabel={`send the recorded ${kind}`}
            disabled={busy || recorder.state === 'idle' || !recipient}
            onPress={() => {
              void recorder.send();
            }}
            style={[
              styles.sendRow,
              {
                borderColor: theme.colors.accent,
                opacity: busy || recorder.state === 'idle' || !recipient ? 0.45 : 1,
              },
            ]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
              {recorder.sending ? 'encrypting…' : 'send'}
            </Text>
          </Pressable>
          {!recipient ? (
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              Pick a recipient to enable sending.
            </Text>
          ) : null}
        </View>

        {/* ---- Queued: honest state ---- */}
        {pendingRows.length > 0 ? (
          <View style={[styles.panel, { borderColor: theme.colors.secondary, backgroundColor: theme.colors.surface }]}>
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              waiting to send
            </Text>
            {pendingRows.map((row) => (
              <View key={row.id} style={styles.pendingRow}>
                <Text
                  allowFontScaling
                  style={{ ...theme.typography.caption, color: theme.colors.textPrimary, flex: 1 }}
                >
                  {row.kind} · {deliveryLabel(row)}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {row.attempts} attempt{row.attempts === 1 ? '' : 's'}
                </Text>
              </View>
            ))}
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              Queued recordings leave this device only after the server accepts them. Nothing here is delivered yet.
            </Text>
          </View>
        ) : null}

        {/* ---- Sent pings ---- */}
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}
        >
          sent pings
        </Text>
        {pings.loading ? <LoadingBlock rows={2} /> : null}
        {!pings.loading && pings.offline ? (
          <ErrorState offline message="You are offline. Sent pings cannot be listed right now." onRetry={pings.reload} />
        ) : null}
        {!pings.loading && !pings.offline && pings.error ? (
          <ErrorState message={pings.error} onRetry={pings.reload} />
        ) : null}
        {!pings.loading && !pings.offline && !pings.error && pingList.length === 0 ? (
          <EmptyState
            title="no pings yet"
            message="A Ping is a 2–10 second note that lands as a notification. Record your first one above."
            actionLabel="open home"
            onAction={() => router.push('/(main)/home')}
          />
        ) : null}
        {pingList.map((message: Message) => (
          <View
            key={message.id}
            style={[styles.card, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
          >
            <Waveform
              values={message.waveform}
              height={26}
              accessibilityLabel={`ping waveform, ${formatDuration(message.durationMs)}`}
            />
            <View style={styles.cardMeta}>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {new Date(message.createdAt).toLocaleString()} · {formatDuration(message.durationMs)}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {message.readAt ? 'read' : message.deliveredAt ? 'delivered' : 'awaiting delivery'}
                {message.expiresAt ? ` · expires ${new Date(message.expiresAt).toLocaleTimeString()}` : ''}
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>

      {/* Recipient picker sits above the scroll view so it covers the screen. */}
      {sheetOpen ? (
        <View style={[styles.sheetBackdrop, { backgroundColor: theme.colors.overlay }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="close recipient list"
            onPress={() => setSheetOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.sheet, { borderColor: theme.colors.border, backgroundColor: theme.colors.background }]}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}
            >
              send to
            </Text>
            {circle.length === 0 ? (
              <EmptyState
                title="no contacts"
                message="Add someone with a QR code or a username before recording."
                actionLabel="open circle"
                onAction={() => {
                  setSheetOpen(false);
                  router.push('/(main)/circle');
                }}
              />
            ) : (
              circle.map((contact) => (
                <Pressable
                  key={contact.id}
                  accessibilityRole="button"
                  accessibilityLabel={`choose ${contact.displayName}`}
                  onPress={() => {
                    setRecipientId(contact.userId);
                    setSheetOpen(false);
                  }}
                  style={[styles.sheetRow, { borderColor: theme.colors.border }]}
                >
                  <ContactAvatar displayName={contact.displayName} size={36} verified={contact.verified} />
                  <View style={styles.recipientText}>
                    <Text
                      allowFontScaling
                      numberOfLines={1}
                      style={{ ...theme.typography.label, color: theme.colors.textPrimary }}
                    >
                      {contact.displayName}
                    </Text>
                    <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                      @{contact.username}
                      {contact.verified ? ' · verified' : ''}
                      {contact.fingerprintChanged ? ' · identity changed' : ''}
                    </Text>
                  </View>
                </Pressable>
              ))
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { padding: 20, gap: 12, flexGrow: 1 },
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 10 },
  kindRow: { flexDirection: 'row', gap: 10 },
  kindChip: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    padding: 10,
    gap: 2,
    minHeight: 44,
    justifyContent: 'center',
  },
  recipientRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, padding: 10 },
  recipientDot: { width: 36, height: 36, borderRadius: 999, borderWidth: 1 },
  recipientText: { flex: 1, gap: 2 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  checkbox: { width: 20, height: 20, borderRadius: 6, borderWidth: 2 },
  recorder: { alignItems: 'center', paddingVertical: 4 },
  sendRow: { borderWidth: 1, borderRadius: 999, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  missedRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  missedText: { flex: 1, gap: 2 },
  action: { borderWidth: 1, borderRadius: 999, minHeight: 40, paddingHorizontal: 14, justifyContent: 'center' },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { borderWidth: 1, borderRadius: 20, padding: 12, gap: 8 },
  cardMeta: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopWidth: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 10,
    maxHeight: '70%',
  },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, padding: 10 },
});