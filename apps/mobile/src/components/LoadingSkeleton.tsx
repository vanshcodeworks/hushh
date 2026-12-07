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
  radius = 8,
  pulse = false,
}: LoadingSkeletonProps): React.ReactElement {
  const theme = useTheme();
  const value = useSharedValue(0);

  useEffect(() => {
    value.value = withRepeat(
      withTiming(1, { duration: pulse ? 600 : 1100, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [pulse, value]);

  const style = useAnimatedStyle(() => ({
    opacity: pulse ? 0.55 + value.value * 0.45 : 0.35 + value.value * 0.25,
    transform: [{ scaleX: pulse ? 1 : 1 + value.value * 0.02 }],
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
          borderRadius: radius,
          backgroundColor: theme.colors.elevated,
        },
      ]}
    />
  );
}

/** A stack of skeletons sized like a voice message card. */
export function MessageSkeleton(): React.ReactElement {
  return (
    <View style={styles.row}>
      <LoadingSkeleton width={48} height={48} radius={24} />
      <View style={styles.column}>
        <LoadingSkeleton width="45%" height={14} />
        <LoadingSkeleton height={28} radius={14} />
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
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  column: {
    flex: 1,
    gap: 8,
  },
});