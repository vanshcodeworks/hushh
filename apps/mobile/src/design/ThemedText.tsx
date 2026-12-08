import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useTheme, type ThemeName } from '../theme/index';
import type { TypographyToken } from '../theme/tokens';

export type TypographyVariant = TypographyToken;

export interface ThemedTextProps {
  children: React.ReactNode;
  variant?: TypographyVariant;
  color?: keyof ReturnType<typeof useTheme>['colors'];
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  accessibilityRole?: 'header' | 'text' | 'link';
  testID?: string;
}

/** Text using theme typography tokens. Never hardcode colors in screens. */
export function ThemedText({
  children,
  variant = 'body-md',
  color = 'onSurface',
  style,
  numberOfLines,
  accessibilityRole,
  testID,
}: ThemedTextProps): React.ReactElement {
  const theme = useTheme();
  const scheme: ThemeName = theme.name;
  return (
    <Text
      allowFontScaling
      numberOfLines={numberOfLines}
      accessibilityRole={accessibilityRole}
      testID={testID}
      style={[theme.typography[variant], { color: theme.colors[color] }, style]}
    >
      {children}
    </Text>
  );
}