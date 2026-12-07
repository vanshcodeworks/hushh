import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton } from '~/components';
import { EncryptedBadge } from '~/components';

/** Screen 1: one idea, one action. */
export default function WelcomeScreen(): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.mark, { borderColor: theme.colors.accent }]}>
        <View style={[styles.bar, { backgroundColor: theme.colors.accent }]} />
        <View style={[styles.barShort, { backgroundColor: theme.colors.secondary }]} />
        <View style={[styles.bar, { backgroundColor: theme.colors.textSecondary }]} />
      </View>
      <Text
        accessibilityRole="header"
        allowFontScaling
        style={{ ...theme.typography.display, color: theme.colors.textPrimary }}
      >
        HUSHH
      </Text>
      <Text
        allowFontScaling
        style={{ ...theme.typography.title, color: theme.colors.secondary, textAlign: 'center' }}
      >
        voice, not noise.
      </Text>
      <Text
        allowFontScaling
        style={{
          ...theme.typography.body,
          color: theme.colors.textSecondary,
          textAlign: 'center',
          maxWidth: 320,
        }}
      >
        Send private voice messages. Make encrypted calls. Nothing is stored where anyone can hear it.
      </Text>
      <EncryptedBadge verified />
      <View style={styles.actions}>
        <HushButton label="get started" onPress={() => router.push('/(onboarding)/privacy')} testID="welcome-start" />
        <HushButton
          label="I already have an account"
          onPress={() => router.push('/(onboarding)/sign-in')}
          variant="ghost"
          size="sm"
          haptic={false}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 24,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginBottom: 6,
  },
  bar: { width: 24, height: 4, borderRadius: 2 },
  barShort: { width: 14, height: 4, borderRadius: 2 },
  actions: { marginTop: 12, gap: 10, alignSelf: 'stretch' },
});