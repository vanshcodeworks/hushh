import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useTheme } from '~/theme';
import { Waveform } from './Waveform';
import { formatDuration } from './DurationLabel';

/** Live recording indicator: pulsing rec dot, live waveform and timer. */
export function RecordingIndicator({
  visible,
  durationMs,
  levels,
}: {
  visible: boolean;
  durationMs: number;
  levels: readonly number[];
}): React.ReactElement | null {
  const theme = useTheme();
  const pulse = useSharedValue(0);

  React.useEffect(() => {
    if (!visible) return;
    pulse.value = 0;
    const { duration, easing } = theme.motion.callPulse;
    pulse.value = withRepeat(withTiming(1, { duration, easing: Easing.bezier(...easing) }), -1, true);
  }, [visible, pulse, theme.motion.callPulse]);

  const dotStyle = useAnimatedStyle(() => ({ opacity: 0.45 + pulse.value * 0.55 }));
  if (!visible) return null;

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`recording, ${formatDuration(durationMs)}`}
      style={[
        styles.wrap,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          borderRadius: theme.radius.full,
          paddingHorizontal: theme.spacing.lg,
          paddingVertical: theme.spacing.sm,
        },
      ]}
    >
      <Animated.View style={[styles.dot, dotStyle, { backgroundColor: theme.colors.error }]} />
      <View style={styles.timer}>
        <Waveform values={levels} height={22} barWidth={3} barGap={4} animate maxBars={24} />
      </View>
      <Animated.Text
        allowFontScaling
        style={[
          theme.typography['mono-md'],
          { color: theme.colors.onBackground, fontVariant: ['tabular-nums'] },
        ]}
      >
        {formatDuration(durationMs)}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1,
    alignSelf: 'center',
    // Fixed-width pill: the waveform inside resamples to fit (see Waveform)
    // instead of stretching/clipping the pill as a take grows.
    width: 264,
    maxWidth: '100%',
    overflow: 'hidden',
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  timer: { width: 128, alignItems: 'center', overflow: 'hidden', flexShrink: 1 },
});