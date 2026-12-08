import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useTheme } from '~/theme';

export interface WaveformProps {
  /** Normalized amplitudes (0..1). */
  values: readonly number[];
  /** Playback progress 0..1; bars before it render in the accent color. */
  progress?: number;
  height?: number;
  barWidth?: number;
  barGap?: number;
  /** Subtle reactive boost while recording/live. */
  animate?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function Waveform({
  values,
  progress = 0,
  height = 40,
  barWidth = 3,
  barGap = 6,
  animate = false,
  style,
  accessibilityLabel = 'audio waveform',
}: WaveformProps): React.ReactElement {
  const theme = useTheme();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (!animate) return;
    pulse.value = 0;
    const { duration, easing } = theme.motion.callPulse;
    pulse.value = withRepeat(withTiming(1, { duration, easing: Easing.bezier(...easing) }), -1, true);
  }, [animate, pulse, theme.motion.callPulse]);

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
          activeColor={theme.colors.primary}
          idleColor={theme.colors.outline}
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
}: {
  index: number;
  bar: number;
  total: number;
  progress: number;
  barWidth: number;
  barGap: number;
  activeColor: string;
  idleColor: string;
}): React.ReactElement {
  const threshold = index / Math.max(1, total);

  return (
    <View
      style={{
        width: barWidth,
        marginRight: barGap,
        borderRadius: barGap,
        height: Math.max(3, bar),
        backgroundColor: progress > threshold ? activeColor : idleColor,
      }}
    />
  );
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