import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/theme';
import { RecordingIndicator } from './RecordingIndicator';
import { VoiceButton, type VoiceButtonState } from './VoiceButton';

export interface RecorderColumnProps {
  state: VoiceButtonState;
  durationMs: number;
  levels: readonly number[];
  onPressIn: () => void;
  onPressOut: () => void;
  onLongPress?: () => void;
  onCancel: () => void;
  /** Stop-and-send side action, shown while recording/locked. */
  onSend?: () => void;
  sendLabel?: string;
  accessibilityLabel?: string;
  testID?: string;
  /**
   * Bottom safe-area inset to rest above (gesture-bar clearance). Screens at
   * the very bottom of the window pass `insets.bottom`; inline recorders
   * inside cards omit it.
   */
  bottomInset?: number;
  /** Extra rows under the button (e.g. undo toast, sending caption). */
  children?: React.ReactNode;
}

/**
 * The one bottom thumb-zone recorder column: fixed-width timer/waveform pill,
 * the big hold-to-record button flanked by Cancel / Send while live, and
 * clearance above the bottom safe-area inset so nothing hides under the
 * gesture bar. Locking is long-press (see VoiceButton) — there is no
 * slide-up gesture: the press stack is Pressable-based with no pan tracking,
 * and adding a competing pan responder risks firing release-to-send early
 * on Android.
 */
export function RecorderColumn({
  state,
  durationMs,
  levels,
  onPressIn,
  onPressOut,
  onLongPress,
  onCancel,
  onSend,
  sendLabel,
  accessibilityLabel,
  testID,
  bottomInset = 0,
  children,
}: RecorderColumnProps): React.ReactElement {
  const theme = useTheme();
  const live = state !== 'idle';
  return (
    <View
      style={[
        styles.column,
        {
          paddingHorizontal: theme.spacing.lg,
          paddingTop: theme.spacing.sm,
          paddingBottom: bottomInset + theme.spacing.md,
          gap: theme.spacing.md,
        },
      ]}
    >
      <RecordingIndicator visible={live} durationMs={durationMs} levels={levels} />
      <VoiceButton
        state={state}
        durationMs={durationMs}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onLongPress={onLongPress}
        onCancel={onCancel}
        onSend={onSend}
        sendLabel={sendLabel}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'center', width: '100%' },
});
