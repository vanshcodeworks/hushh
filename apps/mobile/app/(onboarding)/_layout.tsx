/**
 * Onboarding stack: welcome → privacy → create-account → identity → permissions,
 * with sign-in as the alternative entry for an existing account.
 * Every screen has exactly one primary action; nothing is auto-advanced.
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack } from 'expo-router';
import { useTheme } from '~/theme';

export default function OnboardingLayout(): React.ReactElement {
  const theme = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.background },
      }}
    >
      <Stack.Screen name="welcome" />
      <Stack.Screen name="privacy" />
      <Stack.Screen name="create-account" />
      <Stack.Screen name="identity" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="permissions" />
    </Stack>
  );
}

/** Back affordance shared by the onboarding screens that allow one. */
export function OnboardingBack({ onPress }: { onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel="go back"
      onPress={onPress}
      style={styles.back}
    >
      <View
        style={[
          styles.chevron,
          { borderLeftColor: theme.colors.onSurfaceVariant, borderBottomColor: theme.colors.onSurfaceVariant },
        ]}
      />
      <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurfaceVariant }}>
        back
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    alignSelf: 'flex-start',
  },
  chevron: {
    width: 10,
    height: 10,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '45deg' }],
  },
});