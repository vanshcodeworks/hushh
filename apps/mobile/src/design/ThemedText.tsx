import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useTheme, type ThemeName } from '../theme/index.js';

export type TypographyVariant = 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption';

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
  variant = 'body',
  color = 'textPrimary',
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