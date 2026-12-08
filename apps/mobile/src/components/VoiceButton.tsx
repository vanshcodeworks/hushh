import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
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
  /**
   * Stop-and-send for the explicit side action shown while recording/locked.
   * When omitted, only Cancel flanks the button (release-to-send still works).
   */
  onSend?: () => void;
  /** Label for the side send action (e.g. "send drop"). */
  sendLabel?: string;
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
  onSend,
  sendLabel = 'send recording',
  durationMs = 0,
  accessibilityLabel,
  testID,
}: VoiceButtonProps): React.ReactElement {
  const theme = useTheme();
  const { animatedStyle, onPressIn: scaleIn, onPressOut: scaleOut } = usePressScale();
  const cancelScale = usePressScale();
  const sendScale = usePressScale();
  const ring = useSharedValue(0);
  const ringScale = useSharedValue(1);
  const live = state === 'recording' || state === 'locked';

  React.useEffect(() => {
    const pulse = theme.motion.callPulse;
    if (state === 'recording') {
      ring.value = 0;
      ring.value = withRepeat(
        withTiming(1, { duration: pulse.duration, easing: Easing.bezier(...pulse.easing) }),
        -1,
        true,
      );
    } else {
      const target = state === 'locked' ? 1 : 0;
      const st = theme.motion.stateTransition;
      ring.value = withTiming(target, { duration: st.duration, easing: Easing.bezier(...st.easing) });
    }
  }, [state, ring, theme.motion]);

  React.useEffect(() => {
    const st = theme.motion.stateTransition;
    ringScale.value = withTiming(live ? 1.07 : 1, { duration: st.duration, easing: Easing.bezier(...st.easing) });
  }, [live, ringScale, theme.motion]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ringScale.value }],
    opacity: live ? 1 - ring.value * 0.35 : 0.9,
    borderColor: live ? theme.colors.error : theme.colors.primary,
  }));

  const label = live ? 'stop and send' : 'hold to record a drop';

  return (
    <View style={styles.wrap}>
      <View style={styles.sideSlot}>
        {live ? (
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="cancel recording"
            testID={testID ? `${testID}-cancel` : undefined}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onCancel();
            }}
            onPressIn={cancelScale.onPressIn}
            onPressOut={cancelScale.onPressOut}
            style={[
              styles.sideAction,
              {
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.radius.full,
                minHeight: theme.touch.minTarget,
              },
              cancelScale.animatedStyle,
            ]}
          >
            <Text allowFontScaling style={[theme.typography['label-sm'], { color: theme.colors.onSurfaceVariant }]}>
              cancel
            </Text>
          </AnimatedPressable>
        ) : null}
      </View>

      <View style={styles.haloWrap}>
        <Animated.View
          pointerEvents="none"
          style={[styles.halo, { borderRadius: theme.radius.full }, ringStyle]}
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
              borderRadius: theme.radius.full,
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
            </View>
          )}
        </AnimatedPressable>
      </View>

      <View style={[styles.sideSlot, styles.sideSlotRight]}>
        {live && onSend ? (
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel={sendLabel}
            testID={testID ? `${testID}-send` : undefined}
            onPress={() => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              onSend();
            }}
            onPressIn={sendScale.onPressIn}
            onPressOut={sendScale.onPressOut}
            style={[
              styles.sideAction,
              styles.sendAction,
              {
                backgroundColor: theme.colors.primary,
                borderRadius: theme.radius.full,
                minHeight: theme.touch.minTarget,
              },
              sendScale.animatedStyle,
            ]}
          >
            <Text allowFontScaling style={[theme.typography['label-sm'], { color: theme.colors.onPrimary }]}>
              send
            </Text>
          </AnimatedPressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', width: '100%' },
  sideSlot: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  sideSlotRight: { alignItems: 'flex-end' },
  haloWrap: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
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
  sideAction: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendAction: { borderWidth: 0 },
});