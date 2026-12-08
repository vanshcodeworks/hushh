import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '~/theme';
import { AnimatedPressable, usePressScale } from './press';
import { Waveform } from './Waveform';
import { IconGlyph } from './IconGlyph';
import { formatDuration } from './DurationLabel';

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

/**
 * Inline Drop playback (Home card): an elevated chip with a primary play/pause
 * control, a tappable waveform that fills with progress, and the tabular
 * position. Speed cycles 1x → 2x. Sits inside a bordered card, so it's
 * borderless surface-elevated per the Stitch mock.
 */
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
  const { animatedStyle, onPressIn, onPressOut } = usePressScale();

  return (
    <View
      accessibilityLabel="voice drop playback"
      style={[
        styles.wrap,
        { borderRadius: theme.radius.lg, backgroundColor: theme.colors.surfaceElevated },
      ]}
    >
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={playing ? 'pause' : 'play'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          if (disabled) return;
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onToggle();
        }}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={[
          styles.play,
          { backgroundColor: disabled ? theme.colors.outline : theme.colors.primary },
          animatedStyle,
        ]}
      >
        <IconGlyph name={playing ? 'pause' : 'play'} size={20} color={theme.colors.onPrimary} />
      </AnimatedPressable>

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
        style={styles.track}
      >
        <View pointerEvents="none">
          <Waveform values={waveform} progress={progress} height={32} barWidth={3} barGap={4} />
        </View>
      </Pressable>

      <View style={styles.meta}>
        <Text
          allowFontScaling
          style={[
            theme.typography['mono-md'],
            { color: theme.colors.onSurface, fontVariant: ['tabular-nums'] },
          ]}
        >
          {formatDuration(positionMs)}
        </Text>
        <AnimatedPressable
          accessibilityRole="button"
          accessibilityLabel={`playback speed ${rate}x`}
          disabled={disabled}
          onPress={() => {
            if (disabled) return;
            void Haptics.selectionAsync();
            onCycleRate();
          }}
          style={[
            styles.rate,
            { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface },
          ]}
        >
          <Text
            allowFontScaling
            style={[
              theme.typography['mono-sm'],
              { color: theme.colors.onSurface, fontVariant: ['tabular-nums'] },
            ]}
          >
            {rate}x
          </Text>
        </AnimatedPressable>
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
    padding: 12,
  },
  play: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: { flex: 1, minWidth: 0, height: 32, justifyContent: 'center', overflow: 'hidden' },
  meta: { alignItems: 'flex-end', gap: 6 },
  rate: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    minWidth: 44,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});