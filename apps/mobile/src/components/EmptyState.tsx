import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';
import { HushButton } from './HushButton';

export interface EmptyStateProps {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export function EmptyState({
  title,
  message,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
}: EmptyStateProps): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.mark,
          {
            borderColor: theme.colors.outlineVariant,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.xl,
          },
        ]}
      >
        <View style={[styles.bar, { backgroundColor: theme.colors.primary }]} />
        <View style={[styles.barShort, { backgroundColor: theme.colors.secondary }]} />
        <View style={[styles.bar, { backgroundColor: theme.colors.onSurfaceVariant }]} />
      </View>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={[theme.typography['headline-md'], { color: theme.colors.onBackground, textAlign: 'center' }]}
      >
        {title}
      </Text>
      <Text
        allowFontScaling
        style={[
          theme.typography['body-md'],
          { color: theme.colors.onSurfaceVariant, textAlign: 'center', maxWidth: 320 },
        ]}
      >
        {message}
      </Text>
      {actionLabel && onAction ? <HushButton label={actionLabel} onPress={onAction} /> : null}
      {secondaryActionLabel && onSecondaryAction ? (
        <HushButton label={secondaryActionLabel} onPress={onSecondaryAction} variant="ghost" size="sm" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 32,
    paddingVertical: 48,
  },
  mark: {
    width: 64,
    height: 64,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginBottom: 4,
  },
  bar: { width: 20, height: 3, borderRadius: 2 },
  barShort: { width: 12, height: 3, borderRadius: 2 },
});