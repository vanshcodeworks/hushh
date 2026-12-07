import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useTheme } from '~/theme';
import {
  HushButton,
  VoiceButton,
  VoiceMessageCard,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  RecordingIndicator,
  PrivacyIndicator,
  DurationLabel,
} from '~/components';
import { useConversation } from '~/hooks/useConversation';
import { useRecorder } from '~/hooks/useRecorder';

/** One conversation: the voice timeline and the recording control. */
export default function ConversationScreen(): React.ReactElement {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string }>();
  const conversationId = params.id ?? '';
  const { contact, messages, status, error, send } = useConversation(conversationId);
  const recorder = useRecorder();
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const scrollRef = useRef<{ scrollToEnd: () => void } | null>(null);

  const onSend = useCallback(async () => {
    const recorded = await recorder.stopAndEncrypt();
    if (!recorded) return;
    await send({
      ciphertext: recorded.ciphertext,
      durationMs: recorded.durationMs,
      waveform: recorded.waveform,
      replyToId: replyingTo,
    });
    setReplyingTo(null);
  }, [recorder, replyingTo, send]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          {contact?.displayName ?? 'conversation'}
        </Text>
        <DurationLabel durationMs={messages.length * 0} />
      </View>

      {status === 'pending' ? (
        <View style={styles.stack}>
          <LoadingSkeleton width="100%" height={88} />
          <LoadingSkeleton width="100%" height={88} />
        </View>
      ) : error ? (
        <ErrorState message="we could not load this conversation." onRetry={() => undefined} offline />
      ) : messages.length === 0 ? (
        <EmptyState
          title="no drops yet"
          message="Hold the microphone below and say something. It is encrypted before it leaves this phone."
        />
      ) : (
        <ScrollView
          ref={(node) => {
            scrollRef.current = node as unknown as { scrollToEnd: () => void } | null;
          }}
          contentContainerStyle={styles.list}
        >
          {messages.map((row) => (
            <View key={row.id}>
              <VoiceMessageCard
                message={row.message}
                senderName={row.senderDisplayName ?? (row.outgoing ? 'you' : 'them')}
                outgoing={row.outgoing}
                verified={row.verified}
                onReply={() => setReplyingTo(row.id)}
              />
            </View>
          ))}
        </ScrollView>
      )}

      <View style={styles.dock}>
        <PrivacyIndicator
          visible={recorder.state !== 'idle'}
          label={recorder.state === 'sending' ? 'encrypting and sending' : 'recording'}
        />
        <RecordingIndicator visible={recorder.state !== 'idle'} durationMs={recorder.durationMs} levels={recorder.levels} />
        {replyingTo ? (
          <HushButton label="cancel reply" onPress={() => setReplyingTo(null)} variant="ghost" size="sm" />
        ) : null}
        <VoiceButton
          state={recorder.state === 'sending' ? 'sending' : recorder.state === 'recording' ? 'recording' : 'idle'}
          durationMs={recorder.durationMs}
          onPressIn={() => void recorder.start()}
          onPressOut={() => void recorder.stop()}
          onLongPress={() => recorder.lock()}
          onCancel={() => recorder.cancel()}
          testID="conversation-voice-button"
        />
        <HushButton label="send" onPress={() => void onSend()} disabled={!recorder.hasRecording} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  stack: { padding: 16, gap: 10 },
  list: { padding: 16, gap: 10 },
  dock: { padding: 16, gap: 10, alignItems: 'center' },
});