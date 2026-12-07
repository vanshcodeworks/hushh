import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '~/theme';
import { Waveform } from './Waveform.js';
import { formatDuration } from './DurationLabel.js';

/** Live recording indicator: pulsing mic dot, timer and live waveform. */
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
  const opacity = useSharedValue(0);

  React.useEffect(() => {
    opacity.value = visible ? withRepeat(withTiming(1, { duration: 800 }), -1, true) : withTiming(0, { duration: 150 });
  }, [opacity, visible]);

  const dotStyle = useAnimatedStyle(() => ({ opacity: 0.4 + opacity.value * 0.6 }));
  if (!visible) return null;

  return (
    <View
      accessibilityRole="alert"
      accessibilityLabel={`recording, ${formatDuration(durationMs)}`}
      style={[styles.wrap, { backgroundColor: theme.colors.surface, borderColor: theme.colors.recording }]}
    >
      <Animated.View style={[styles.dot, dotStyle, { backgroundColor: theme.colors.recording }]} />
      <View style={styles.timer}>
        <Waveform values={levels} height={22} animate />
      </View>
      <Animated.Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.recording }}>
        {formatDuration(durationMs)}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  timer: { minWidth: 96, maxWidth: 160 },
});