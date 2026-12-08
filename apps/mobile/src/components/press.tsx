import React, { useCallback, useMemo } from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '~/theme';

/**
 * A Pressable that participates in the Reanimated UI thread so the tactile
 * `tapScale` feedback actually animates. Every interactive surface in the
 * system routes its press through here so the feel is identical everywhere.
 */
export const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface UsePressScaleResult {
  /** Attach this to the style array so the node scales on the UI thread. */
  animatedStyle: StyleProp<ViewStyle>;
  onPressIn: () => void;
  onPressOut: () => void;
}

/**
 * Tactile press feedback: scale to the theme's `tapScale` (0.95) over
 * `motion.tapFeedback` (100ms) with the exact cubic-bezier(0.2, 0, 0, 1)
 * curve, and spring back to 1 on release. No press is faster than 100ms.
 */
export function usePressScale(scaleTo?: number): UsePressScaleResult {
  const theme = useTheme();
  const scale = useSharedValue(1);

  const timing = useMemo(() => {
    const { duration, easing } = theme.motion.tapFeedback;
    return { duration, easing: Easing.bezier(...easing) };
  }, [theme.motion.tapFeedback]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const onPressIn = useCallback(() => {
    scale.value = withTiming(scaleTo ?? theme.tapScale, timing);
  }, [scaleTo, scale, theme.tapScale, timing]);

  const onPressOut = useCallback(() => {
    scale.value = withTiming(1, timing);
  }, [scale, timing]);

  return {
    animatedStyle: animatedStyle as unknown as StyleProp<ViewStyle>,
    onPressIn,
    onPressOut,
  };
}

/**
 * Reusable configured-easing helpers so no component ever hardcodes a curve
 * or duration. Everything resolves in 100–260ms; the only long loop is the
 * call pulse.
 */
export function useEasings() {
  const theme = useTheme();
  return useMemo(
    () => ({
      tap: { duration: theme.motion.tapFeedback.duration, easing: Easing.bezier(...theme.motion.tapFeedback.easing) },
      state: { duration: theme.motion.stateTransition.duration, easing: Easing.bezier(...theme.motion.stateTransition.easing) },
      sheet: { duration: theme.motion.sheetEnter.duration, easing: Easing.bezier(...theme.motion.sheetEnter.easing) },
      pulse: { duration: theme.motion.callPulse.duration, easing: Easing.bezier(...theme.motion.callPulse.easing) },
    }),
    [theme.motion],
  );
}