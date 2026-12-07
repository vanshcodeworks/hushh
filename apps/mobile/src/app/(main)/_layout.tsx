import React from 'react';
import { Tabs } from 'expo-router';
import { useTheme } from '~/theme';

/** Minimal bottom navigation: home / drops / circle / profile. */
export default function MainLayout(): React.ReactElement {
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.accent,
        tabBarInactiveTintColor: theme.colors.textSecondary,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
        },
        tabBarLabelStyle: { ...theme.typography.caption },
      }}
    >
      <Tabs.Screen name="home" options={{ title: 'home' }} />
      <Tabs.Screen name="drops" options={{ title: 'drops' }} />
      <Tabs.Screen name="circle" options={{ title: 'circle' }} />
      <Tabs.Screen name="profile" options={{ title: 'profile' }} />
    </Tabs>
  );
}