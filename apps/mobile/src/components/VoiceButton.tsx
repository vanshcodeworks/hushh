import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '~/theme';

export type VoiceButtonState = 'idle' | 'recording' | 'locked' | 'sending';

export interface VoiceButtonProps {
  state?: VoiceButtonState;
  onPressIn: () => void;
  onPressOut: () => void;
  onLongPress?: () => void;
  onCancel: () => void;
  /** Current recording duration in ms, shown inside the ring. */
  durationMs?: number;
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * The primary recording control. Hold to record, release to stop; long press
 * locks recording so hands can be put down. Every state is visible and labelled.
 */
export function VoiceButton({
  state = 'idle',
  onPressIn,
  onPressOut,
  onLongPress,
  onCancel,
  durationMs = 0,
  accessibilityLabel,
  testID,
}: VoiceButtonProps): React.ReactElement {
  const theme = useTheme();
  const scale = useSharedValue(1);
  const pulse = useSharedValue(0);

  React.useEffect(() => {
    if (state === 'recording') {
      scale.value = withSpring(1.08);
      pulse.value = withRepeat(withTiming(1, { duration: 700 }), -1, true);
    } else if (state === 'locked') {
      scale.value = withSpring(1);
      pulse.value = withSequence(withTiming(1, { duration: 200 }), withRepeat(withTiming(0, { duration: 500 }), 3, true));
    } else {
      scale.value = withSpring(1);
      pulse.value = withTiming(0, { duration: 200 });
    }
  }, [state, scale, pulse]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    borderColor: state === 'recording' ? theme.colors.recording : theme.colors.accent,
    opacity: state === 'idle' ? 1 : 1 - pulse.value * 0.15,
  }));

  const label =
    state === 'recording' || state === 'locked' ? 'stop and send' : 'hold to record a drop';

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={onLongPress ? 'hold, release to send, or long press to lock' : 'hold to record, release to send'}
        accessibilityState={{ busy: state !== 'idle' }}
        testID={testID}
        onPressIn={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          onPressIn();
        }}
        onPressOut={() => {
          if (state !== 'locked') onPressOut();
        }}
        onLongPress={() => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          onLongPress?.();
        }}
        style={styles.touchable}
      >
        <Animated.View
          style={[
            ringStyle,
            styles.ring,
            { backgroundColor: state === 'idle' ? theme.colors.accent : theme.colors.surface },
          ]}
        >
          {state === 'idle' ? (
            <View style={[styles.mic, { backgroundColor: theme.colors.background }]} />
          ) : (
            <View style={styles.inner}>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textPrimary }}>
                {Math.max(1, Math.round(durationMs / 1000))}s
              </Text>
            </View>
          )}
        </Animated.View>
      </Pressable>

      {state !== 'idle' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="cancel recording"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onCancel();
          }}
          style={[styles.cancel, { borderColor: theme.colors.border }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            cancel
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  touchable: { alignItems: 'center', justifyContent: 'center' },
  ring: {
    width: 96,
    height: 96,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mic: {
    width: 26,
    height: 26,
    borderTopLeftRadius: 13,
    borderTopRightRadius: 13,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
  },
  inner: { alignItems: 'center', justifyContent: 'center' },
  cancel: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});