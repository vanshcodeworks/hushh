import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '~/theme';

export type HushButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type HushButtonSize = 'sm' | 'md' | 'lg';

export interface HushButtonProps {
  label: string;
  onPress: () => void;
  variant?: HushButtonVariant;
  size?: HushButtonSize;
  disabled?: boolean;
  loading?: boolean;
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
  haptic = true,
  accessibilityHint,
  style,
  testID,
}: HushButtonProps): React.ReactElement {
  const theme = useTheme();
  const inactive = disabled || loading;

  const background = {
    primary: theme.colors.accent,
    secondary: theme.colors.secondary,
    ghost: 'transparent',
    danger: theme.colors.danger,
  }[variant];

  const foreground = {
    primary: theme.colors.background,
    secondary: theme.colors.textPrimary,
    ghost: theme.colors.textPrimary,
    danger: theme.colors.background,
  }[variant];

  const height = { sm: 40, md: theme.touch.buttonHeight, lg: 64 }[size];
  const fontSize = { sm: 14, md: 16, lg: 18 }[size];

  return (
    <Pressable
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
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: height,
          borderRadius: theme.radius.pill,
          backgroundColor: background,
          opacity: inactive ? 0.45 : pressed ? 0.86 : 1,
          borderWidth: variant === 'ghost' ? 1 : 0,
          borderColor: theme.colors.border,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
        style,
      ]}
    >
      <View style={styles.content}>
        {loading ? <ActivityIndicator color={foreground} style={styles.spinner} /> : null}
        <Text
          allowFontScaling
          numberOfLines={1}
          style={{ ...theme.typography.label, color: foreground, fontSize }}
        >
          {label}
        </Text>
      </View>
    </Pressable>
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
  spinner: {
    marginRight: 2,
  },
});