import React, { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useTheme } from '~/theme';

export interface LoadingSkeletonProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  /** Emit a short pulse instead of a shimmer sweep. */
  pulse?: boolean;
}

export function LoadingSkeleton({
  width = '100%',
  height = 16,
  radius,
  pulse = false,
}: LoadingSkeletonProps): React.ReactElement {
  const theme = useTheme();
  const value = useSharedValue(0);

  useEffect(() => {
    value.value = 0;
    const { duration, easing } = theme.motion.callPulse;
    value.value = withRepeat(withTiming(1, { duration, easing: Easing.bezier(...easing) }), -1, true);
  }, [pulse, value, theme.motion.callPulse]);

  const style = useAnimatedStyle(() => ({
    opacity: pulse ? 0.5 + value.value * 0.5 : 0.35 + value.value * 0.25,
  }));

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        style,
        {
          width,
          height,
          borderRadius: radius ?? theme.radius.sm,
          backgroundColor: theme.colors.surfaceElevated,
        },
      ]}
    />
  );
}

/** A stack of skeletons sized like a voice message card. */
export function MessageSkeleton(): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          borderRadius: theme.radius.xl,
        },
      ]}
    >
      <LoadingSkeleton width={44} height={44} radius={22} />
      <View style={styles.column}>
        <LoadingSkeleton width="45%" height={14} />
        <LoadingSkeleton height={28} radius={theme.radius.lg} />
        <LoadingSkeleton width="25%" height={12} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  column: {
    flex: 1,
    gap: 8,
  },
});