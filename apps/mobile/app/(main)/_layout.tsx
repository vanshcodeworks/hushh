/**
 * Main tabs: exactly Home / Drops / Circle / Profile. Contextual routes
 * (conversation, call, walkie, capsules, wave, rooms, security, settings,
 * contacts, qr, scan, notifications) live in the root stack, not here.
 */
import React from 'react';
import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';
import { Icon, type IconName } from '~/design';
import { useTheme } from '~/theme';

const TABS: readonly { name: string; title: string; icon: IconName }[] = [
  { name: 'home', title: 'home', icon: 'mic' },
  { name: 'drops', title: 'drops', icon: 'wave' },
  { name: 'circle', title: 'circle', icon: 'users' },
  { name: 'profile', title: 'profile', icon: 'user' },
];

export default function MainLayout(): React.ReactElement {
  const theme = useTheme();

  const iconColor = (color: ColorValue): string => (typeof color === 'string' ? color : theme.colors.textSecondary);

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
        sceneStyle: { backgroundColor: theme.colors.background },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ color }) => <Icon name={tab.icon} color={iconColor(color)} size={22} />,
          }}
        />
      ))}
    </Tabs>
  );
}