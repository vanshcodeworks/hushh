import React, { useCallback, useRef, useState } from 'react';
import {
  PanResponder,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '~/theme';
import { Waveform } from './Waveform';
import { formatDuration } from './DurationLabel';

/**
 * WaveformScrubber — the large playback bento (Drop Playback): a tappable /
 * draggable waveform that fills with `primary` up to `progress` on an `outline`
 * track, flanked by tabular `mono-md` elapsed / total figures. Drag anywhere on
 * the bars to seek. Exposes the `adjustable` a11y role with live value.
 */
export interface WaveformScrubberProps {
  values: readonly number[];
  progress: number;
  positionMs: number;
  durationMs: number;
  onSeek: (progress: number) => void;
  height?: number;
  barWidth?: number;
  barGap?: number;
  accessibilityLabel?: string;
  /** Optional controls rendered under the times (play, replay, speed…). */
  footer?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function WaveformScrubber({
  values,
  progress,
  positionMs,
  durationMs,
  onSeek,
  height = 96,
  barWidth = 6,
  barGap = 6,
  accessibilityLabel = 'drop playback scrubber',
  footer,
  style,
  testID,
}: WaveformScrubberProps): React.ReactElement {
  const theme = useTheme();
  const [measured, setMeasured] = useState(1);

  const seekFromX = useCallback(
    (x: number) => {
      const ratio = Math.max(0, Math.min(1, x / measured));
      onSeek(ratio);
    },
    [measured, onSeek],
  );

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event: GestureResponderEvent) => seekFromX(event.nativeEvent.locationX),
      onPanResponderMove: (event: GestureResponderEvent) => seekFromX(event.nativeEvent.locationX),
    }),
  ).current;

  const percent = Math.round(Math.max(0, Math.min(1, progress)) * 100);

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          borderRadius: theme.radius.xl,
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          padding: theme.spacing.xl,
        },
        style,
      ]}
    >
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min: 0, max: 100, now: percent }}
        accessibilityHint="drag to seek through the voice drop"
        onLayout={(event) => {
          width.current = event.nativeEvent.layout.width;
          setMeasured(event.nativeEvent.layout.width);
        }}
        style={[styles.scrubber, { height }]}
        {...responder.panHandlers}
      >
        <Waveform
          values={values}
          progress={progress}
          height={height}
          barWidth={barWidth}
          barGap={barGap}
          accessibilityLabel={accessibilityLabel}
        />
      </View>

      <View style={styles.times}>
        <Time>{formatDuration(positionMs)}</Time>
        <Time>{formatDuration(durationMs)}</Time>
      </View>

      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
}

function Time({ children }: { children: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <Text allowFontScaling style={[theme.typography['mono-md'], { color: theme.colors.onSurfaceVariant }]}>
      {children}
    </Text>
  );
}

import { Text } from 'react-native';

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    gap: 16,
  },
  scrubber: {
    justifyContent: 'center',
  },
  times: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footer: { marginTop: 0 },
});