/**
 * Wave: short broadcast voice notes. The list, reactions and deletion are real
 * service calls. Posting records real audio, encrypts it on this device for the
 * chosen recipients' devices, uploads the ciphertext and creates the Wave with a
 * 24-hour default expiry.
 *
 * There is no offline queue for Waves, so this screen says that plainly and
 * disables the recorder while offline instead of accepting a recording that
 * could never be delivered.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import { EmptyState, ErrorState, PrivacyIndicator, RecordingIndicator, VoiceButton, Waveform, formatDuration } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useOnline, useResource } from './_layout';
import { createWave, deleteWave, listWaves, reactToWave } from '~/services/wave';
import { listContacts } from '~/services/contacts';
import { getMe } from '~/services/auth';
import { uuid } from '~/services/uuid';
import { errorMessage } from '~/services/api-client';
import {
  MAX_WAVE_RECIPIENTS,
  WAVE_DEFAULT_EXPIRY_MS,
  WAVE_MAX_MS,
  WAVE_MIN_MS,
  uploadEncryptedAudio,
  useVoiceRecorder,
  type EncryptedAudio,
} from '~/features/voice-send';
import type { Contact, Wave } from '@hushh/contracts';

const REACTIONS = ['❤️', '🔥', '😂'] as const;

const EXPIRY_OPTIONS: readonly { label: string; ms: number }[] = [
  { label: '1 hour', ms: 60 * 60 * 1000 },
  { label: '6 hours', ms: 6 * 60 * 60 * 1000 },
  { label: '24 hours', ms: 24 * 60 * 60 * 1000 },
  { label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
];

interface Notice {
  text: string;
  tone: 'info' | 'warn';
}

/**
 * Honest failure copy for a post. A schema mismatch on the *response* happens
 * after the server has already stored the Wave, so it must never be reported as
 * "nothing was posted" — it is reported as "posted, but unreadable here".
 */
function postFailureNotice(cause: unknown): Notice {
  const message = errorMessage(cause);
  if (/Unexpected server response|INVALID_RESPONSE/i.test(message)) {
    return {
      text: `${message} — the server may already have accepted this Wave even though this build cannot read its reply. Use "reload" to check the list.`,
      tone: 'warn',
    };
  }
  return { text: `${message} — nothing was posted.`, tone: 'warn' };
}

export default function WaveRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const online = useOnline();
  const waves = useResource(['waves'], listWaves);
  const me = useResource(['me'], getMe);
  const contacts = useResource(['contacts'], listContacts);

  const [composing, setComposing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [expiryMs, setExpiryMs] = useState<number>(WAVE_DEFAULT_EXPIRY_MS);
  const [caption, setCaption] = useState('');
  const [posting, setPosting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const list = useMemo(() => waves.data ?? [], [waves.data]);
  const circle = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);

  const toggle = (userId: string): void => {
    setSelected((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : current.length >= MAX_WAVE_RECIPIENTS
          ? current
          : [...current, userId],
    );
  };

  const onCaptured = useCallback(
    async (recording: EncryptedAudio): Promise<void> => {
      if (selected.length === 0) {
        setNotice({ text: 'Choose at least one contact before posting.', tone: 'warn' });
        return;
      }
      const waveId = uuid();
      setPosting(true);
      try {
        const objectId = await uploadEncryptedAudio(recording.envelope, `wave-${waveId}`);
        try {
          const wave = await createWave({
            id: waveId,
            objectId,
            durationMs: recording.durationMs,
            waveform: recording.waveform,
            recipientIds: selected,
            expiresAt: new Date(Date.now() + expiryMs).toISOString(),
            caption: caption.trim().length > 0 ? caption.trim() : undefined,
          });
          setNotice({
            text: `Wave posted to ${selected.length} contact${selected.length === 1 ? '' : 's'} · disappears ${new Date(
              wave.expiresAt,
            ).toLocaleString()}.`,
            tone: 'info',
          });
          setComposing(false);
          setSelected([]);
          setCaption('');
          waves.reload();
        } catch (cause) {
          setNotice(postFailureNotice(cause));
        }
      } catch (cause) {
        setNotice({ text: `${errorMessage(cause)} — nothing was uploaded or posted.`, tone: 'warn' });
      } finally {
        setPosting(false);
      }
    },
    [caption, expiryMs, selected, waves],
  );

  const recorder = useVoiceRecorder({
    recipientIds: () => selected,
    flag: 'FEATURE_WAVE',
    featureName: 'Posting a Wave',
    minMs: WAVE_MIN_MS,
    maxMs: WAVE_MAX_MS,
    label: 'A wave',
    onCaptured,
  });

  const noticeText = recorder.notice ?? notice?.text ?? '';
  const noticeTone = recorder.notice ? 'warn' : (notice?.tone ?? 'info');
  const busy = posting || busyId !== null;

  const react = async (wave: Wave, emoji: string): Promise<void> => {
    setBusyId(wave.id);
    setNotice(null);
    try {
      await reactToWave(wave.id, { emoji });
      waves.reload();
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (wave: Wave): Promise<void> => {
    setBusyId(wave.id);
    setNotice(null);
    try {
      await deleteWave(wave.id);
      waves.reload();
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
          wave
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          rollout state: {stateOf('FEATURE_WAVE')}
        </Text>

        <NoticeBanner text={noticeText} tone={noticeTone} />

        <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {online ? 'posting is available' : 'posting needs the network'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            {online
              ? 'Pick the contacts a wave is for, then record it. The audio is encrypted on this device for their devices and uploaded as ciphertext; only accepted contacts can be chosen. Waves disappear on their own — 24 hours by default.'
              : 'You are offline. A Wave is created by the server at the moment you post it and there is no offline queue for it, so recording here is disabled until you are back online. Pings and Drops still queue locally.'}
          </Text>

          <View style={styles.panelActions}>
            {online ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={composing ? 'close the wave composer' : 'post a new wave'}
                disabled={busy}
                onPress={() => {
                  setComposing((value) => !value);
                  recorder.clearNotice();
                  setNotice(null);
                }}
                style={[styles.primary, { borderColor: theme.colors.accent }]}
              >
                <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
                  {composing ? 'close composer' : 'post a wave'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="reload the wave list"
              disabled={waves.loading}
              onPress={() => waves.reload()}
              style={[styles.primary, { borderColor: theme.colors.border }]}
            >
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                {waves.loading ? 'reloading…' : 'reload'}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* ---- Composer ---- */}
        {composing && online ? (
          <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
            <Text allowFontScaling style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
              new wave
            </Text>

            {contacts.loading ? (
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                loading your circle…
              </Text>
            ) : contacts.error ? (
              <ErrorState message={contacts.error} onRetry={contacts.reload} />
            ) : circle.length === 0 ? (
              <EmptyState
                title="no one to wave at"
                message="Only accepted contacts can see a Wave. Add someone with a QR code or a username."
                actionLabel="open circle"
                onAction={() => router.push('/(main)/circle')}
              />
            ) : (
              <>
                <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                  send to ({selected.length}/{MAX_WAVE_RECIPIENTS})
                </Text>
                <View style={styles.chips}>
                  {circle.map((contact: Contact) => {
                    const active = selected.includes(contact.userId);
                    return (
                      <Pressable
                        key={contact.id}
                        accessibilityRole="checkbox"
                        accessibilityLabel={`include ${contact.displayName}`}
                        accessibilityState={{ checked: active }}
                        disabled={busy}
                        onPress={() => toggle(contact.userId)}
                        style={[
                          styles.chip,
                          {
                            borderColor: active ? theme.colors.accent : theme.colors.border,
                            backgroundColor: active ? theme.colors.elevated : 'transparent',
                          },
                        ]}
                      >
                        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textPrimary }}>
                          {contact.displayName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}

            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              disappears after
            </Text>
            <View style={styles.chips}>
              {EXPIRY_OPTIONS.map((option) => {
                const active = expiryMs === option.ms;
                return (
                  <Pressable
                    key={option.label}
                    accessibilityRole="radio"
                    accessibilityLabel={`expires after ${option.label}`}
                    accessibilityState={{ checked: active }}
                    disabled={busy}
                    onPress={() => setExpiryMs(option.ms)}
                    style={[
                      styles.chip,
                      {
                        borderColor: active ? theme.colors.accent : theme.colors.border,
                        backgroundColor: active ? theme.colors.elevated : 'transparent',
                      },
                    ]}
                  >
                    <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textPrimary }}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              accessibilityLabel="wave caption"
              allowFontScaling
              maxLength={120}
              editable={!busy}
              onChangeText={setCaption}
              placeholder="caption (optional, shown to recipients)"
              placeholderTextColor={theme.colors.textSecondary}
              value={caption}
              style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary }]}
            />
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              The caption is metadata, not audio: it is not encrypted, so keep it non-identifying.
            </Text>

            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              Record {Math.round(WAVE_MIN_MS / 1000)}–{Math.round(WAVE_MAX_MS / 1000)} seconds. The recording is
              encrypted for the selected contacts' devices before anything is uploaded.
            </Text>

            <PrivacyIndicator visible={recorder.state !== 'idle'} label="recording wave" />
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
                accessibilityLabel={selected.length > 0 ? 'record a wave' : 'choose recipients first'}
                onPressIn={() => {
                  if (selected.length === 0) {
                    setNotice({
                      text: 'Choose at least one contact first — a wave encrypted for nobody cannot be posted.',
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
              accessibilityLabel="post the recorded wave"
              disabled={busy || recorder.state === 'idle' || selected.length === 0}
              onPress={() => {
                void recorder.send();
              }}
              style={[
                styles.primary,
                {
                  borderColor: theme.colors.accent,
                  opacity: busy || recorder.state === 'idle' || selected.length === 0 ? 0.45 : 1,
                },
              ]}
            >
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
                {posting ? 'encrypting and uploading…' : 'post wave'}
              </Text>
            </Pressable>
            {selected.length === 0 ? (
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                Choose at least one contact to enable posting.
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* ---- Existing waves ---- */}
        {waves.loading ? <LoadingBlock rows={3} /> : null}
        {!waves.loading && waves.offline ? (
          <ErrorState offline message="You are offline. Waves cannot be loaded right now." onRetry={waves.reload} />
        ) : null}
        {!waves.loading && !waves.offline && waves.error ? (
          <ErrorState message={waves.error} onRetry={waves.reload} />
        ) : null}
        {!waves.loading && !waves.offline && !waves.error && list.length === 0 ? (
          <EmptyState
            title="no waves"
            message="Waves are short broadcast notes that disappear. Nothing has been posted to you yet."
            actionLabel="open home"
            onAction={() => router.push('/(main)/home')}
          />
        ) : null}

        {list.map((wave) => {
          const mine = wave.authorId === me.data?.id;
          const counts = Object.entries(wave.reactionCounts ?? {})
            .map(([emoji, count]) => `${emoji} ${count}`)
            .join('  ');
          return (
            <View
              key={wave.id}
              style={[styles.card, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
            >
              <View style={styles.cardHeader}>
                <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                  {mine ? 'your wave' : 'a wave for you'}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {formatDuration(wave.durationMs)} · {wave.viewCount} view{wave.viewCount === 1 ? '' : 's'} ·{' '}
                  {new Date(wave.createdAt).toLocaleString()}
                </Text>
              </View>
              {wave.caption ? (
                <Text allowFontScaling numberOfLines={2} style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
                  {wave.caption}
                </Text>
              ) : null}
              <Waveform values={wave.waveform} height={30} accessibilityLabel={`wave waveform, ${formatDuration(wave.durationMs)}`} />
              {counts ? (
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {counts}
                </Text>
              ) : null}
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                disappears {new Date(wave.expiresAt).toLocaleString()}
              </Text>
              <View style={styles.actions}>
                {REACTIONS.map((emoji) => (
                  <Pressable
                    key={emoji}
                    accessibilityRole="button"
                    accessibilityLabel={`react with ${emoji}`}
                    disabled={busyId === wave.id}
                    onPress={() => void react(wave, emoji)}
                    style={styles.reaction}
                  >
                    <Text style={{ fontSize: 18 }}>{emoji}</Text>
                  </Pressable>
                ))}
                {mine ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="delete this wave"
                    disabled={busyId === wave.id}
                    onPress={() => void remove(wave)}
                    style={styles.delete}
                  >
                    <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                      delete
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { padding: 20, gap: 12, flexGrow: 1 },
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 10 },
  panelActions: { flexDirection: 'row', gap: 10 },
  primary: { borderWidth: 1, borderRadius: 999, minHeight: 44, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44 },
  recorder: { alignItems: 'center', paddingVertical: 4 },
  card: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 10 },
  cardHeader: { gap: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reaction: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  delete: { marginLeft: 'auto', minHeight: 40, justifyContent: 'center', paddingHorizontal: 8 },
});