import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '~/theme';

export interface WaveformProps {
  /** Normalized amplitudes (0..1). */
  values: readonly number[];
  /** Playback progress 0..1; bars before it render in the accent color. */
  progress?: number;
  height?: number;
  barWidth?: number;
  barGap?: number;
  animate?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function Waveform({
  values,
  progress = 0,
  height = 40,
  barWidth = 3,
  barGap = 3,
  animate = false,
  style,
  accessibilityLabel = 'audio waveform',
}: WaveformProps): React.ReactElement {
  const theme = useTheme();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (!animate) return;
    pulse.value = 0;
    pulse.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [animate, pulse]);

  const bars = useMemo(() => normalize(values, height), [values, height]);

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={[styles.row, style]}
    >
      {bars.map((bar, index) => (
        <Bar
          key={`${index}-${bar}`}
          index={index}
          bar={bar}
          total={bars.length}
          progress={progress}
          barWidth={barWidth}
          barGap={barGap}
          activeColor={theme.colors.waveformProgress}
          idleColor={theme.colors.waveformTrack}
          animate={animate}
          pulse={pulse}
        />
      ))}
    </View>
  );
}

function Bar({
  index,
  bar,
  total,
  progress,
  barWidth,
  barGap,
  activeColor,
  idleColor,
  animate,
  pulse,
}: {
  index: number;
  bar: number;
  total: number;
  progress: number;
  barWidth: number;
  barGap: number;
  activeColor: string;
  idleColor: string;
  animate: boolean;
  pulse: { value: number };
}): React.ReactElement {
  const threshold = index / Math.max(1, total);
  const played = threshold <= progress;
  const style = useAnimatedStyle(() => {
    const boost = animate ? 0.25 + (index % 4) * 0.12 : 0;
    return {
      height: bar * (1 + boost * pulse.value),
      backgroundColor: played ? activeColor : idleColor,
      opacity: played ? 1 : 0.5,
    };
  });

  return <Animated.View style={[{ width: barWidth, marginRight: barGap, borderRadius: barGap }, style]} />;
}

/** Deterministically pad/reduce values to a fixed bar count. */
function normalize(values: readonly number[], maxHeight: number): number[] {
  if (values.length === 0) return new Array(48).fill(0.12 * maxHeight);
  const barHeight = (v: number) => Math.max(3, Math.round(Math.min(1, Math.max(0, v)) * maxHeight));
  if (values.length <= 120) return values.map(barHeight);
  const step = values.length / 120;
  const out: number[] = [];
  for (let i = 0; i < 120; i++) {
    const start = Math.floor(i * step);
    out.push(values[start] ?? 0);
  }
  return out.map(barHeight);
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});