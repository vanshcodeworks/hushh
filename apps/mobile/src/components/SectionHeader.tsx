import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '~/theme';
import { AnimatedPressable, usePressScale } from './press';

/**
 * Section header — the "Your Circle" / "Security & Preferences" row: a
 * `headline-md` Outfit title on `background`, optional trailing text action
 * ("See all" in `primary`, `label-sm`) and an optional `mono-sm` subtitle.
 */
export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Render the title on a surface card instead of the page background. */
  onSurface?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function SectionHeader({
  title,
  subtitle,
  actionLabel,
  onAction,
  onSurface = false,
  style,
  testID,
}: SectionHeaderProps): React.ReactElement {
  const theme = useTheme();

  return (
    <View
      accessibilityRole="header"
      testID={testID}
      style={[styles.row, style]}
    >
      <View style={styles.textGroup}>
        <Text
          allowFontScaling
          numberOfLines={1}
          style={[
            theme.typography['headline-md'],
            { color: onSurface ? theme.colors.onSurface : theme.colors.onBackground },
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text allowFontScaling style={[theme.typography['mono-sm'], { color: theme.colors.onSurfaceVariant }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {actionLabel && onAction ? <SectionAction label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

function SectionAction({ label, onPress }: { label: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale();
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[styles.action, { minHeight: theme.touch.minTarget, justifyContent: 'center' }, animatedStyle]}
    >
      <Text allowFontScaling style={[theme.typography['label-sm'], { color: theme.colors.primary }]}>
        {label}
      </Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  textGroup: { flex: 1, gap: 2 },
  action: { paddingHorizontal: 4 },
});