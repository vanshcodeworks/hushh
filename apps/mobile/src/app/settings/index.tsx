import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme, useThemeControls } from '~/theme';
import { HushButton, EmptyState } from '~/components';
import { useSettingsSections } from '~/hooks/useSettingsSections';

export default function SettingsScreen(): React.ReactElement {
  const theme = useTheme();
  const { preference, toggleScheme } = useThemeControls();
  const { sections } = useSettingsSections();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        settings
      </Text>

      <View style={styles.block}>
        <Text style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>appearance</Text>
        <HushButton
          label={preference === 'dark' ? 'dark' : 'light'}
          onPress={toggleScheme}
          size="sm"
          variant="ghost"
          accessibilityHint="switches between dark and light"
        />
      </View>

      {sections.map((section) => (
        <HushButton
          key={section.route}
          label={section.label}
          onPress={() => router.push(section.route as never)}
          variant="ghost"
          haptic={false}
          testID={`settings-${section.id}`}
        />
      ))}

      <EmptyState
        title="about HUSHH"
        message="HUSHH is a private voice network. No phone number is required to use it."
      />
      <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        version 0.1.0
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10, paddingBottom: 40 },
  block: { gap: 6 },
});