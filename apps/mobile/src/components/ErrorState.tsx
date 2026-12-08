import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';
import { HushButton } from './HushButton';

export interface ErrorStateProps {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  offline?: boolean;
}

export function ErrorState({
  title,
  message,
  retryLabel = 'Try again',
  onRetry,
  offline = false,
}: ErrorStateProps): React.ReactElement {
  const theme = useTheme();
  const color = offline ? theme.colors.onSurfaceVariant : theme.colors.error;
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.wrap,
        {
          borderColor: color,
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.xl,
        },
      ]}
    >
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={[theme.typography['label-sm'], { color, textTransform: 'uppercase', letterSpacing: 0.6 }]}
      >
        {title ?? (offline ? 'offline' : 'error')}
      </Text>
      <Text
        allowFontScaling
        style={[
          theme.typography['body-md'],
          { color: theme.colors.onSurface, textAlign: 'center' },
        ]}
      >
        {message}
      </Text>
      {onRetry ? <HushButton label={retryLabel} onPress={onRetry} variant="ghost" size="sm" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderWidth: 1,
    padding: 16,
    gap: 8,
    alignItems: 'center',
  },
});