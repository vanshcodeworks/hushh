/**
 * Branded loading indicator: five voice bars breathing in sequence.
 * Used wherever a screen previously showed a blank view or a generic
 * spinner (font gates, busy states) so loading feels like HUSHH.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '~/design/useReducedMotion';
import { useTheme } from '~/theme';

const BARS = [10, 18, 27, 18, 10] as const;

export function WaveLoading(): React.ReactElement {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const waves = useRef(BARS.map(() => new Animated.Value(0.35))).current;

  useEffect(() => {
    if (reduced) return;
    const loops = waves.map((wave, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 140),
          Animated.timing(wave, {
            toValue: 1,
            duration: theme.motion.stateTransition.duration,
            useNativeDriver: true,
          }),
          Animated.timing(wave, {
            toValue: 0.35,
            duration: theme.motion.stateTransition.duration,
            useNativeDriver: true,
          }),
          Animated.delay(Math.max(0, (BARS.length - 1 - i) * 140)),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [reduced, theme.motion.stateTransition.duration, waves]);

  return (
    <View style={styles.wrap} accessibilityLabel="loading">
      {BARS.map((height, i) => (
        <Animated.View
          key={i}
          style={[
            styles.bar,
            {
              height,
              borderRadius: theme.radius.full,
              backgroundColor: i % 2 === 0 ? theme.colors.primary : theme.colors.secondary,
              opacity: reduced ? 0.6 : waves[i],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  bar: {
    width: 4,
  },
});
