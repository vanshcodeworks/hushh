/**
 * Main tabs: exactly Home / Drops / Circle / Profile. Contextual routes
 * (conversation, call, walkie, capsules, wave, rooms, security, settings,
 * contacts, qr, scan, notifications) live in the root stack, not here.
 *
 * The tab bar is the Tactile Bento navigation: a Paper White track with a 1px
 * outline-variant hairline on top, outline icons (never filled glyphs) in
 * onSurfaceVariant when inactive and primary when active, the active item
 * carried by a surfaceElevated pill, and exact label-sm labels.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '~/design';
import { useFontsReady, useTheme } from '~/theme';

const TABS: readonly { name: string; title: string; icon: IconName }[] = [
  { name: 'home', title: 'Home', icon: 'mic' },
  { name: 'drops', title: 'Drops', icon: 'wave' },
  { name: 'circle', title: 'Circle', icon: 'users' },
  { name: 'profile', title: 'Profile', icon: 'user' },
];

export default function MainLayout(): React.ReactElement {
  const theme = useTheme();
  const fontsReady = useFontsReady();
  const insets = useSafeAreaInsets();

  if (!fontsReady) {
    // Text must never flash in a fallback font: paint the ground and wait.
    return <View style={{ flex: 1, backgroundColor: theme.colors.background }} />;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        tabBarLabelStyle: { ...theme.typography['label-sm'] },
        tabBarItemStyle: { padding: 0 },
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.outlineVariant,
          borderTopWidth: 1,
          elevation: 0,
          height: theme.touch.minTarget + theme.spacing.md * 2 + insets.bottom,
          paddingTop: theme.spacing.md,
          paddingBottom: theme.spacing.md,
          paddingHorizontal: theme.spacing.xl,
        },
        sceneStyle: { backgroundColor: theme.colors.background },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarLabel: ({ focused }) => (
              <View
                style={[
                  styles.item,
                  {
                    gap: theme.spacing.xs,
                    height: theme.touch.minTarget,
                    paddingHorizontal: theme.spacing.lg,
                    borderRadius: theme.radius.full,
                    backgroundColor: focused ? theme.colors.surfaceElevated : 'transparent',
                  },
                ]}
              >
                <Icon
                  name={tab.icon}
                  color={focused ? theme.colors.primary : theme.colors.onSurfaceVariant}
                  size={24}
                />
                <Text
                  allowFontScaling
                  style={{
                    ...theme.typography['label-sm'],
                    color: focused ? theme.colors.primary : theme.colors.onSurfaceVariant,
                  }}
                >
                  {tab.title}
                </Text>
              </View>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});