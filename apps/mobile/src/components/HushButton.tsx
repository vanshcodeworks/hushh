import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '~/theme';
import { AnimatedPressable, usePressScale } from './press';

export type HushButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type HushButtonSize = 'sm' | 'md' | 'lg';

export interface HushButtonProps {
  label: string;
  onPress: () => void;
  variant?: HushButtonVariant;
  size?: HushButtonSize;
  disabled?: boolean;
  loading?: boolean;
  /** Optional leading glyph. */
  icon?: React.ReactNode;
  haptic?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function HushButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  icon,
  haptic = true,
  accessibilityHint,
  style,
  testID,
}: HushButtonProps): React.ReactElement {
  const theme = useTheme();
  const inactive = disabled || loading;
  const { animatedStyle, onPressIn, onPressOut } = usePressScale();

  const solid = variant !== 'ghost';
  const background = {
    primary: theme.colors.primary,
    secondary: theme.colors.secondary,
    ghost: 'transparent',
    danger: theme.colors.error,
  }[variant];
  const foreground = {
    primary: theme.colors.onPrimary,
    secondary: theme.colors.onSecondary,
    ghost: theme.colors.primary,
    danger: theme.colors.onError,
  }[variant];

  const height = { sm: 40, md: theme.touch.minTarget, lg: 64 }[size];
  const type = size === 'sm' ? theme.typography['label-sm'] : theme.typography['label-lg'];

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      testID={testID}
      onPress={() => {
        if (inactive) return;
        if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.base,
        {
          minHeight: height,
          borderRadius: theme.radius.full,
          backgroundColor: background,
          borderWidth: variant === 'ghost' ? 1 : 0,
          borderColor: theme.colors.outlineVariant,
          opacity: inactive ? 0.45 : 1,
        },
        animatedStyle,
        style,
      ]}
    >
      <View style={styles.content}>
        {icon ? <View style={styles.icon}>{icon}</View> : null}
        {loading ? <ActivityIndicator color={foreground} style={styles.spinner} /> : null}
        <Text allowFontScaling numberOfLines={1} style={[type, { color: foreground }]}>
          {label}
        </Text>
      </View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  icon: { alignItems: 'center', justifyContent: 'center' },
  spinner: {
    marginRight: 2,
  },
});