import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '~/theme';
import { Waveform } from './Waveform.js';
import { formatDuration } from './DurationLabel.js';

export interface PlaybackControlsProps {
  playing: boolean;
  progress: number;
  positionMs: number;
  durationMs: number;
  rate: number;
  waveform: readonly number[];
  onToggle: () => void;
  onSeek: (progress: number) => void;
  onCycleRate: () => void;
  disabled?: boolean;
}

const RATES = [1, 1.25, 1.5, 2] as const;

export function PlaybackControls({
  playing,
  progress,
  positionMs,
  durationMs,
  rate,
  waveform,
  onToggle,
  onSeek,
  onCycleRate,
  disabled = false,
}: PlaybackControlsProps): React.ReactElement {
  const theme = useTheme();

  return (
    <View
      accessibilityLabel="voice drop playback"
      style={[styles.wrap, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? 'pause' : 'play'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          if (disabled) return;
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onToggle();
        }}
        style={[
          styles.play,
          { backgroundColor: disabled ? theme.colors.elevated : theme.colors.accent },
        ]}
      >
        <View
          style={[
            playing ? styles.pause : styles.triangle,
            { backgroundColor: disabled ? theme.colors.textSecondary : theme.colors.background },
          ]}
        />
      </Pressable>

      <View style={styles.track}>
        <Waveform values={waveform} progress={progress} height={34} />
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="seek within the voice drop"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
          disabled={disabled}
          onPress={(event) => {
            if (disabled) return;
            const x = event.nativeEvent.locationX;
            const layoutWidth = (event.currentTarget as unknown as { layoutWidth?: number }).layoutWidth ?? 1;
            onSeek(Math.max(0, Math.min(1, x / layoutWidth)));
          }}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <View style={styles.meta}>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {formatDuration(positionMs)}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`playback speed ${rate}x`}
          disabled={disabled}
          onPress={() => {
            if (disabled) return;
            void Haptics.selectionAsync();
            onCycleRate();
          }}
          style={[styles.rate, { borderColor: theme.colors.border }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {rate}x
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export const PLAYBACK_RATES = RATES;

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 20,
    padding: 12,
  },
  play: {
    width: 48,
    height: 48,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  triangle: {
    width: 0,
    height: 0,
    marginLeft: 3,
    borderTopWidth: 8,
    borderBottomWidth: 8,
    borderLeftWidth: 14,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
  },
  pause: { width: 16, height: 16, borderRadius: 3 },
  track: { flex: 1, height: 34, justifyContent: 'center' },
  meta: { alignItems: 'flex-end', gap: 6 },
  rate: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    minWidth: 44,
    alignItems: 'center',
  },
});