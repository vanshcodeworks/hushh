import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useTheme } from '~/theme';
import { AnimatedPressable, usePressScale } from './press';
import { IconGlyph } from './IconGlyph';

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
 * Press uses the system `tapScale`; recording drives the `callPulse` ring.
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
  const { animatedStyle, onPressIn: scaleIn, onPressOut: scaleOut } = usePressScale();
  const cancelScale = usePressScale();
  const ring = useSharedValue(0);
  const ringScale = useSharedValue(1);
  const live = state === 'recording' || state === 'locked';

  React.useEffect(() => {
    const { duration, easing } = theme.motion.callPulse;
    if (state === 'recording') {
      ring.value = 0;
      ring.value = withRepeat(withTiming(1, { duration, easing }), -1, true);
    } else if (state === 'locked') {
      ring.value = withTiming(1, { duration: theme.motion.stateTransition.duration, easing });
    } else {
      ring.value = withTiming(0, { duration: theme.motion.stateTransition.duration, easing });
    }
  }, [state, ring, theme.motion]);

  React.useEffect(() => {
    const { duration, easing } = theme.motion.stateTransition;
    ringScale.value = withTiming(live ? 1.16 : 1, { duration, easing });
  }, [live, ringScale, theme.motion]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ringScale.value }],
    opacity: live ? 1 - ring.value * 0.35 : 0.9,
    borderColor: live ? theme.colors.error : theme.colors.primary,
  }));

  const label = live ? 'stop and send' : 'hold to record a drop';

  return (
    <View style={styles.wrap}>
      <View style={styles.haloWrap}>
        <Animated.View
          pointerEvents="none"
          style={[styles.halo, ringStyle]}
        />
        <AnimatedPressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityHint={onLongPress ? 'hold, release to send, or long press to lock' : 'hold to record, release to send'}
          accessibilityState={{ busy: live }}
          testID={testID}
          onPressIn={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            scaleIn();
            onPressIn();
          }}
          onPressOut={() => {
            scaleOut();
            if (state !== 'locked') onPressOut();
          }}
          onLongPress={() => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onLongPress?.();
          }}
          style={[
            styles.button,
            {
              backgroundColor: state === 'idle' ? theme.colors.primary : theme.colors.surface,
              borderWidth: live ? 1 : 0,
              borderColor: theme.colors.outlineVariant,
            },
            animatedStyle,
          ]}
        >
          {state === 'idle' ? (
            <IconGlyph name="mic" size={34} color={theme.colors.onPrimary} />
          ) : (
            <View style={styles.stopLayer}>
              <View style={[styles.stop, { backgroundColor: theme.colors.error }]} />
              <Text allowFontScaling style={[theme.typography['mono-md'], { color: theme.colors.onSurface, fontVariant: ['tabular-nums'] }]}>
                {Math.max(1, Math.round(durationMs / 1000))}s
              </Text>
            </View>
          )}
        </AnimatedPressable>
      </View>

      {state !== 'idle' ? (
        <AnimatedPressable
          accessibilityRole="button"
          accessibilityLabel="cancel recording"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onCancel();
          }}
          style={[
            scaleAnimated(),
            styles.cancel,
            { borderColor: theme.colors.outlineVariant, minHeight: theme.touch.minTarget },
          ]}
        >
          <Text allowFontScaling style={[theme.typography['label-sm'], { color: theme.colors.onSurfaceVariant }]}>
            cancel
          </Text>
        </AnimatedCancel>
      ) : null}
    </View>
  );
}

/* small helpers to keep the press affordance DRY on the cancel + inline buttons */
function scaleAnimated() {
  return { transform: [{ scale: 1 }] } as const;
}

function AnimatedCancel(props: React.ComponentProps<typeof AnimatedPressable>) {
  return <AnimatedPressable {...props} />;
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  haloWrap: { alignItems: 'center', justifyContent: 'center' },
  halo: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 2,
  },
  button: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopLayer: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  stop: { width: 22, height: 22, borderRadius: 6 },
  cancel: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});