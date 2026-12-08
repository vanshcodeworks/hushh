/**
 * Fallback for unmatched routes (stale deep links, removed screens).
 * Keeps navigation recoverable instead of stranding the user on the
 * default Expo Router screen.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '~/design';
import { useTheme } from '~/theme';

export default function NotFoundRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + theme.spacing['3xl'],
          paddingBottom: insets.bottom + theme.spacing.xl,
          paddingHorizontal: theme.spacing.pageMargin,
          gap: theme.spacing.lg,
        },
      ]}
    >
      <View
        style={[
          styles.badge,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.outlineVariant,
            borderRadius: theme.radius.full,
          },
        ]}
      >
        <Icon name="alert" color={theme.colors.primary} size={20} />
      </View>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
      >
        This path doesn’t exist
      </Text>
      <Text
        allowFontScaling
        style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
      >
        The link may be old or the screen may have moved. Nothing has been lost , 
        head back home and try again.
      </Text>
      <Text
        allowFontScaling
        onPress={() => router.replace('/')}
        accessibilityRole="button"
        style={[
          styles.action,
          {
            backgroundColor: theme.colors.primary,
            color: theme.colors.onPrimary,
            borderRadius: theme.radius.full,
            paddingHorizontal: theme.spacing.xl,
            paddingVertical: theme.spacing.md,
            ...theme.typography['label-lg'],
          },
        ]}
      >
        Go home
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  badge: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  action: {
    overflow: 'hidden',
    textAlign: 'center',
  },
});
