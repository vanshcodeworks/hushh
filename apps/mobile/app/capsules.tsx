/**
 * Capsules: scheduled Drops. List, reschedule and cancel are real service
 * calls. Scheduling a new one records real audio, encrypts it on this device,
 * uploads the ciphertext and creates the capsule with the device's IANA
 * timezone. There is no offline queue for capsules — the screen says so instead
 * of pretending a recording made offline will arrive on time.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import {
  BottomSheet,
  ContactAvatar,
  EmptyState,
  ErrorState,
  PrivacyIndicator,
  RecordingIndicator,
  VoiceButton,
  formatDuration,
} from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, isCryptoAvailable, unavailableMessage, useOnline, useResource } from './_layout';
import { createCapsule, deleteCapsule, listCapsules, updateCapsule } from '~/services/capsules';
import { listContacts } from '~/services/contacts';
import { uuid } from '~/services/uuid';
import { errorMessage } from '~/services/api-client';
import {
  CAPSULE_MAX_MS,
  CAPSULE_MIN_MS,
  uploadEncryptedAudio,
  useVoiceRecorder,
  type EncryptedAudio,
} from '~/features/voice-send';
import type { Capsule, Contact } from '@hushh/contracts';

function nextWeekIso(): string {
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
}

/** The device's IANA zone; never guesses. Falls back to UTC and says so. */
function deviceTimezone(): { timezone: string; exact: boolean } {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof zone === 'string' && zone.length > 0) return { timezone: zone, exact: true };
  } catch {
    // Intl is unavailable in this runtime.
  }
  return { timezone: 'UTC', exact: false };
}

interface Notice {
  text: string;
  tone: 'info' | 'warn';
}

const MAX_STEP = { days: 365, hours: 23, minutes: 59 } as const;

export default function CapsulesRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const online = useOnline();
  const capsules = useResource(['capsules'], listCapsules);
  const contacts = useResource(['contacts'], listContacts);
  const cryptoReady = isCryptoAvailable();

  const zone = useMemo(() => deviceTimezone(), []);

  const [composing, setComposing] = useState(false);
  const [recipientId, setRecipientId] = useState('');
  const [note, setNote] = useState('');
  const [days, setDays] = useState(1);
  const [hours, setHours] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const list = capsules.data ?? [];
  const circle = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);
  const recipient = useMemo(
    () => circle.find((contact) => contact.userId === recipientId) ?? null,
    [circle, recipientId],
  );

  const offsetMs = ((days * 24 + hours) * 60 + minutes) * 60 * 1000;
  const deliverAt = new Date(Date.now() + offsetMs);
  const deliverInFuture = deliverAt.getTime() > Date.now() + 30_000;

  /** Simple numeric picker: days clamp at 0, hours and minutes wrap. */
  const STEPS: readonly { label: string; value: number; setter: (next: number) => void; max: number; wrap: boolean }[] = [
    { label: 'days', value: days, setter: setDays, max: MAX_STEP.days, wrap: false },
    { label: 'hours', value: hours, setter: setHours, max: MAX_STEP.hours, wrap: true },
    { label: 'min', value: minutes, setter: setMinutes, max: MAX_STEP.minutes, wrap: true },
  ];

  const onCaptured = async (recording: EncryptedAudio): Promise<void> => {
    if (!recipient) {
      setNotice({ text: 'Choose a recipient before scheduling.', tone: 'warn' });
      return;
    }
    const capsuleId = uuid();
    setSending(true);
    try {
      // Step 1 of 2: the ciphertext object. If this succeeds and the capsule is
      // not created, the user is told exactly that — never "scheduled".
      const objectId = await uploadEncryptedAudio(recording.envelope, `capsule-${capsuleId}`);
      try {
        const capsule = await createCapsule({
          id: capsuleId,
          recipientId: recipient.userId,
          objectId,
          deliverAt: deliverAt.toISOString(),
          durationMs: recording.durationMs,
          waveform: recording.waveform,
          timezone: zone.timezone,
          note: note.trim().length > 0 ? note.trim() : undefined,
        });
        setNotice({
          text: `Scheduled: encrypted audio uploaded and the capsule delivers ${new Date(
            capsule.deliverAt,
          ).toLocaleString()} (${capsule.timezone}).`,
          tone: 'info',
        });
        setComposing(false);
        setNote('');
        capsules.reload();
      } catch (cause) {
        setNotice({
          text: `${errorMessage(cause)} — the encrypted audio was uploaded but the capsule was not created, so nothing is scheduled.`,
          tone: 'warn',
        });
      }
    } catch (cause) {
      setNotice({
        text: `${errorMessage(cause)} — nothing was uploaded or scheduled.`,
        tone: 'warn',
      });
    } finally {
      setSending(false);
    }
  };

  const recorder = useVoiceRecorder({
    recipientIds: () => (recipient ? [recipient.userId] : []),
    flag: 'FEATURE_CAPSULES',
    featureName: 'Scheduling a Capsule',
    minMs: CAPSULE_MIN_MS,
    maxMs: CAPSULE_MAX_MS,
    label: 'A capsule',
    onCaptured,
  });

  const noticeText = recorder.notice ?? notice?.text ?? '';
  const noticeTone = recorder.notice ? 'warn' : (notice?.tone ?? 'info');
  const busy = sending || busyId !== null;

  const nudge = (
    value: number,
    setter: (next: number) => void,
    max: number,
    delta: number,
    wrap: boolean,
  ): void => {
    const next = value + delta;
    if (wrap) {
      const span = max + 1;
      setter(((next % span) + span) % span);
    } else {
      setter(Math.max(0, Math.min(max, next)));
    }
  };

  const reschedule = async (capsule: Capsule): Promise<void> => {
    setBusyId(capsule.id);
    setNotice(null);
    try {
      await updateCapsule(capsule.id, { deliverAt: nextWeekIso() });
      capsules.reload();
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (capsule: Capsule): Promise<void> => {
    setBusyId(capsule.id);
    setNotice(null);
    try {
      await deleteCapsule(capsule.id);
      capsules.reload();
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setBusyId(null);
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
          capsules
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          rollout state: {stateOf('FEATURE_CAPSULES')} · device timezone: {zone.timezone}
          {zone.exact ? '' : ' (unresolved — UTC used)'}
        </Text>

        <NoticeBanner text={noticeText} tone={noticeTone} />

        <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {cryptoReady ? 'scheduling is available' : 'scheduling is not available yet'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            {cryptoReady
              ? 'Record a capsule, choose a recipient and a delivery moment. The audio is encrypted on this device and uploaded as ciphertext; the capsule is created on the server immediately, so this needs the network.'
              : 'A Capsule carries encrypted audio. The crypto adapter is not exposed by this build, so new capsules cannot be created here. Existing ones can still be rescheduled or cancelled.'}
          </Text>
          {!cryptoReady ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="why scheduling is unavailable"
              onPress={() => setNotice({ text: unavailableMessage('FEATURE_CAPSULES', 'Scheduling a Capsule'), tone: 'warn' })}
              style={styles.why}
            >
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.secondary }}>
                why can't I schedule?
              </Text>
            </Pressable>
          ) : null}
          {!online ? (
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
              You are offline. Capsules cannot be scheduled or listed right now — recording below is disabled because
              there is no offline queue for capsules. Pings and Drops still queue locally.
            </Text>
          ) : null}

          {cryptoReady && online ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={composing ? 'close the capsule composer' : 'schedule a new capsule'}
              disabled={busy}
              onPress={() => {
                setComposing((value) => !value);
                recorder.clearNotice();
                setNotice(null);
              }}
              style={[styles.composeToggle, { borderColor: theme.colors.accent }]}
            >
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
                {composing ? 'close composer' : 'schedule a capsule'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* ---- Composer ---- */}
        {composing && cryptoReady && online ? (
          <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
            <Text allowFontScaling style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
              new capsule
            </Text>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="choose a recipient for the capsule"
              disabled={busy}
              onPress={() => setSheetOpen(true)}
              style={[styles.row, { borderColor: theme.colors.border }]}
            >
              {recipient ? (
                <ContactAvatar displayName={recipient.displayName} size={36} verified={recipient.verified} />
              ) : (
                <View style={[styles.dot, { borderColor: theme.colors.border }]} />
              )}
              <View style={styles.rowText}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                  {recipient?.displayName ?? 'choose a recipient'}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {recipient ? `@${recipient.username}` : 'only accepted contacts can receive a capsule'}
                </Text>
              </View>
            </Pressable>

            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              deliver in
            </Text>
            <View style={styles.stepperRow}>
              {STEPS.map((field) => (
                <View key={field.label} style={styles.stepper}>
                  <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                    {field.label}
                  </Text>
                  <View style={styles.stepperControls}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`decrease ${field.label}`}
                      disabled={busy}
                      onPress={() => nudge(field.value, field.setter, field.max, -1, field.wrap)}
                      style={[styles.stepperButton, { borderColor: theme.colors.border }]}
                    >
                      <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                        −
                      </Text>
                    </Pressable>
                    <Text
                      allowFontScaling
                      style={{ ...theme.typography.heading, color: theme.colors.textPrimary, minWidth: 36, textAlign: 'center' }}
                    >
                      {field.value}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`increase ${field.label}`}
                      disabled={busy}
                      onPress={() => nudge(field.value, field.setter, field.max, 1, field.wrap)}
                      style={[styles.stepperButton, { borderColor: theme.colors.border }]}
                    >
                      <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                        +
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
            <View style={styles.presetRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="deliver in one hour"
                disabled={busy}
                onPress={() => {
                  setDays(0);
                  setHours(1);
                  setMinutes(0);
                }}
                style={[styles.preset, { borderColor: theme.colors.border }]}
              >
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textPrimary }}>
                  in 1 hour
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="deliver in one week"
                disabled={busy}
                onPress={() => {
                  setDays(7);
                  setHours(0);
                  setMinutes(0);
                }}
                style={[styles.preset, { borderColor: theme.colors.border }]}
              >
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textPrimary }}>
                  in 1 week
                </Text>
              </Pressable>
            </View>
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              delivers {deliverAt.toLocaleString()} · {zone.timezone}
              {deliverInFuture ? '' : ' · too soon, pick a later moment'}
            </Text>

            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              note (optional, stays on the server)
            </Text>
            <TextInput
              accessibilityLabel="capsule note"
              allowFontScaling
              maxLength={120}
              editable={!busy}
              onChangeText={setNote}
              placeholder="what this capsule is, shown before it opens"
              placeholderTextColor={theme.colors.textSecondary}
              value={note}
              style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary }]}
            />
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              The note is metadata, not audio: it is never encrypted, so keep it non-identifying.
            </Text>

            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              Record {Math.round(CAPSULE_MIN_MS / 1000)}–{Math.round(CAPSULE_MAX_MS / 1000)} seconds. The recording is
              encrypted on this device before anything is uploaded.
            </Text>

            <PrivacyIndicator visible={recorder.state !== 'idle'} label="recording capsule" />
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
                accessibilityLabel={recipient ? `record a capsule for ${recipient.displayName}` : 'choose a recipient first'}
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
              accessibilityLabel="upload and schedule the recorded capsule"
              disabled={busy || recorder.state === 'idle' || !recipient || !deliverInFuture}
              onPress={() => {
                void recorder.send();
              }}
              style={[
                styles.composeToggle,
                {
                  borderColor: theme.colors.accent,
                  opacity: busy || recorder.state === 'idle' || !recipient || !deliverInFuture ? 0.45 : 1,
                },
              ]}
            >
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
                {sending ? 'encrypting and uploading…' : 'schedule this capsule'}
              </Text>
            </Pressable>
            {!recipient ? (
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                Choose a recipient to enable scheduling.
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* ---- Existing capsules ---- */}
        {capsules.loading ? <LoadingBlock rows={3} /> : null}
        {!capsules.loading && capsules.offline ? (
          <ErrorState offline message="You are offline. Capsules cannot be loaded right now." onRetry={capsules.reload} />
        ) : null}
        {!capsules.loading && !capsules.offline && capsules.error ? (
          <ErrorState message={capsules.error} onRetry={capsules.reload} />
        ) : null}
        {!capsules.loading && !capsules.offline && !capsules.error && list.length === 0 ? (
          <EmptyState
            title="no capsules"
            message="A Capsule is a Drop that arrives at an exact moment, in the recipient's timezone."
            actionLabel="open home"
            onAction={() => router.push('/(main)/home')}
          />
        ) : null}

        {list.map((capsule) => (
          <View
            key={capsule.id}
            style={[styles.card, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
          >
            <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              {capsule.note ?? 'scheduled drop'} · {capsule.status}
            </Text>
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              delivers {new Date(capsule.deliverAt).toLocaleString()} · {capsule.timezone} ·{' '}
              {formatDuration(capsule.durationMs)}
              {capsule.deliveredAt ? ` · delivered ${new Date(capsule.deliveredAt).toLocaleString()}` : ''}
            </Text>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="reschedule this capsule one week later"
                disabled={busyId === capsule.id || capsule.status !== 'scheduled'}
                onPress={() => void reschedule(capsule)}
                style={[styles.action, { borderColor: theme.colors.border }]}
              >
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
                  +1 week
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="cancel this capsule"
                disabled={busyId === capsule.id || capsule.status === 'cancelled'}
                onPress={() => void cancel(capsule)}
                style={[styles.action, { borderColor: theme.colors.danger }]}
              >
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                  cancel
                </Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>

      <BottomSheet visible={sheetOpen} title="deliver to" onClose={() => setSheetOpen(false)}>
        {circle.length === 0 ? (
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            You have no contacts yet. Scan someone's invite QR to add them, then schedule a capsule.
          </Text>
        ) : (
          circle.map((contact: Contact) => (
            <Pressable
              key={contact.id}
              accessibilityRole="button"
              accessibilityLabel={`choose ${contact.displayName}`}
              onPress={() => {
                setRecipientId(contact.userId);
                setSheetOpen(false);
              }}
              style={[styles.row, { borderColor: theme.colors.border }]}
            >
              <ContactAvatar displayName={contact.displayName} size={36} verified={contact.verified} />
              <View style={styles.rowText}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                  {contact.displayName}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  @{contact.username}
                  {contact.fingerprintChanged ? ' · identity changed — verify again' : ''}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { padding: 20, gap: 12, flexGrow: 1 },
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 10 },
  why: { minHeight: 36, justifyContent: 'center' },
  composeToggle: { borderWidth: 1, borderRadius: 999, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, padding: 10 },
  rowText: { flex: 1, gap: 2 },
  dot: { width: 36, height: 36, borderRadius: 999, borderWidth: 1 },
  stepperRow: { flexDirection: 'row', gap: 10 },
  stepper: { flex: 1, gap: 4, alignItems: 'center' },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepperButton: { borderWidth: 1, borderRadius: 999, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  presetRow: { flexDirection: 'row', gap: 10 },
  preset: { borderWidth: 1, borderRadius: 999, minHeight: 36, paddingHorizontal: 14, justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44 },
  recorder: { alignItems: 'center', paddingVertical: 4 },
  card: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 8 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  action: { borderWidth: 1, borderRadius: 999, minHeight: 40, paddingHorizontal: 16, justifyContent: 'center' },
});