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
  /** Hard cap on bar count (bubbles pass a small cap so they never overflow). */
  maxBars?: number;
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
  maxBars = 120,
  style,
  accessibilityLabel = 'audio waveform',
}: WaveformProps): React.ReactElement {
  // Fit the bars to the width the parent actually gives us. Without this a
  // 120-sample take renders >1000px of bars inside an 80%-width bubble and
  // overflows the card on device.
  const [measuredWidth, setMeasuredWidth] = React.useState(0);
  const fitBars =
    measuredWidth > 0
      ? Math.max(6, Math.min(maxBars, Math.floor((measuredWidth + barGap) / (barWidth + barGap))))
      : maxBars;
  const theme = useTheme();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (!animate) return;
    pulse.value = 0;
    const { duration, easing } = theme.motion.callPulse;
    pulse.value = withRepeat(withTiming(1, { duration, easing: Easing.bezier(...easing) }), -1, true);
  }, [animate, pulse, theme.motion.callPulse]);

  const bars = useMemo(() => normalize(values, height, fitBars), [values, height, fitBars]);

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width;
        if (width > 0 && width !== measuredWidth) setMeasuredWidth(width);
      }}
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

/** Deterministically pad/reduce values to at most `maxBars` bars. */
function normalize(values: readonly number[], maxHeight: number, maxBars: number): number[] {
  const barHeight = (v: number) => Math.max(3, Math.round(Math.min(1, Math.max(0, v)) * maxHeight));
  if (values.length === 0) return new Array(Math.min(48, maxBars)).fill(0.12 * maxHeight);
  if (values.length <= maxBars) return values.map(barHeight);
  const step = values.length / maxBars;
  const out: number[] = [];
  for (let i = 0; i < maxBars; i++) {
    const start = Math.floor(i * step);
    out.push(values[start] ?? 0);
  }
  return out.map(barHeight);
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    flexShrink: 1,
    maxWidth: '100%',
  },
});