import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '~/theme';

/**
 * Trust Check code — the 6-digit voice verification code read aloud and shown
 * grouped ("842 · 195"). Tabular `mono-md`, wrapped in a hairline `surface`
 * chip with an optional verified lock glyph. Verified reads in `success`.
 */
export interface TrustCodeProps {
  /** 6 digits, e.g. "842195". Grouped into 3-3 for legibility. */
  code: string;
  verified?: boolean;
  showLock?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function groupTrustCode(code: string): string {
  const digits = code.replace(/\D/g, '');
  const groups: string[] = [];
  for (let i = 0; i < digits.length; i += 3) {
    groups.push(digits.slice(i, i + 3));
  }
  return groups.filter(Boolean).join(' · ');
}

export function TrustCode({
  code,
  verified = false,
  showLock = false,
  style,
  testID,
}: TrustCodeProps): React.ReactElement {
  const theme = useTheme();
  const grouped = groupTrustCode(code);
  const color = verified ? theme.colors.success : theme.colors.primary;

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`trust check code ${code.split('').join(' ')}`}
      testID={testID}
      style={[
        styles.row,
        {
          borderRadius: theme.radius.full,
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.xs,
        },
        style,
      ]}
    >
      {showLock ? <LockMark color={color} size={14} /> : null}
      <Text allowFontScaling style={[theme.typography['mono-md'], { color, fontVariant: ['tabular-nums'] }]}>
        {grouped}
      </Text>
    </View>
  );
}

function LockMark({ color, size }: { color: string; size: number }): React.ReactElement {
  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      <View
        style={{
          position: 'absolute',
          left: size * 0.3,
          top: 0,
          width: size * 0.4,
          height: size * 0.34,
          borderWidth: 2,
          borderBottomWidth: 0,
          borderColor: color,
          borderTopLeftRadius: size * 0.2,
          borderTopRightRadius: size * 0.2,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: size * 0.16,
          top: size * 0.34,
          width: size * 0.68,
          height: size * 0.5,
          borderRadius: size * 0.12,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    borderWidth: 1,
  },
});