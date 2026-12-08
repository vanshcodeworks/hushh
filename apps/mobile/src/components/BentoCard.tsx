import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '~/theme';
import { AnimatedPressable, usePressScale } from './press';

/**
 * The bento unit: a crisp `surface` module on `background` with a 1px
 * `outlineVariant` hairline border and `radius.xl` (24px) corners — no drop
 * shadow. Pass `accent` for a live-voice / recorded accent modal tint (a 5%
 * tint layer plus an accent hairline), matching the Stitch cards.
 */
export type BentoAccent = 'primary' | 'secondary' | 'success' | 'none';

export interface BentoCardProps {
  children?: React.ReactNode;
  accent?: BentoAccent;
  onPress?: () => void;
  /** Content padding. Defaults to spacing.lg (16). */
  padding?: number;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function BentoCard({
  children,
  accent = 'none',
  onPress,
  padding,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID,
}: BentoCardProps): React.ReactElement {
  const theme = useTheme();
  const accentColor = ACCENT_COLOR[accent](theme);
  const borderColor = accent === 'none' ? theme.colors.outlineVariant : accentColor;
  const pad = padding ?? theme.spacing.lg;

  const inner = (
    <>
      {accent !== 'none' ? <View style={[styles.tint, { backgroundColor: accentColor }]} pointerEvents="none" /> : null}
      <View style={{ padding: pad }}>{children}</View>
    </>
  );

  const base: ViewStyle = { backgroundColor: theme.colors.surface, borderColor, borderRadius: theme.radius.xl };

  if (onPress) {
    const { animatedStyle, onPressIn, onPressOut } = usePressScale();
    return (
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? 'open'}
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        testID={testID}
        style={[styles.container, base, animatedStyle, style]}
      >
        {inner}
      </AnimatedPressable>
    );
  }

  return (
    <View
      accessibilityRole={accessibilityLabel ? 'none' : undefined}
      testID={testID}
      style={[styles.container, base, style]}
    >
      {inner}
    </View>
  );
}

const ACCENT_COLOR: Record<BentoAccent, (t: ReturnType<typeof useTheme>) => string> = {
  primary: (t) => t.colors.primary,
  secondary: (t) => t.colors.secondary,
  success: (t) => t.colors.success,
  none: (t) => t.colors.outlineVariant,
};

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  tint: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.05,
  },
});