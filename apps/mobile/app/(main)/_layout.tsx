/**
 * Main tabs: exactly Home / Drops / Circle / Profile. Contextual routes
 * (conversation, call, walkie, capsules, wave, rooms, security, settings,
 * contacts, qr, scan, notifications) live in the root stack, not here.
 *
 * The tab bar is the Tactile Bento navigation: a Paper White track with a 1px
 * outline-variant hairline on top, outline icons (never filled glyphs) in
 * onSurfaceVariant when inactive and primary when active, the active item
 * carried by a surfaceElevated pill, and exact label-sm labels.
 *
 * Icon + label use the standard tabBarIcon/tabBarLabel slots (a custom
 * tabBarLabel embedding its own icon+text double-renders and overflows the
 * bar — seen on device as placeholder boxes with clipped labels). The pill
 * treatment lives in tabBarButton instead.
 */
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { WaveLoading } from '~/components/WaveLoading';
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
    // Text must never flash in a fallback font: paint the ground, show a
    // spinner (no text), and wait for the design fonts.
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <WaveLoading />
      </View>
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        tabBarLabelStyle: { ...theme.typography['label-sm'] },
        tabBarIconStyle: { marginBottom: 2 },
        tabBarItemStyle: { padding: 0 },
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.outlineVariant,
          borderTopWidth: 1,
          elevation: 0,
          height: 64 + insets.bottom,
          paddingBottom: insets.bottom,
          paddingTop: theme.spacing.sm,
          paddingHorizontal: theme.spacing.lg,
        },
        tabBarButton: ({ children, onPress, accessibilityState, disabled }) => (
          <Pressable
            onPress={onPress}
            disabled={disabled}
            accessibilityState={accessibilityState}
            style={({ pressed }) => [
              styles.tabButton,
              {
                height: theme.touch.minTarget,
                paddingHorizontal: theme.spacing.lg,
                borderRadius: theme.radius.full,
                backgroundColor: accessibilityState?.selected
                  ? theme.colors.surfaceElevated
                  : 'transparent',
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            {children}
          </Pressable>
        ),
        sceneStyle: { backgroundColor: theme.colors.background },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarLabel: tab.title,
            tabBarIcon: ({ focused }) => (
              <Icon
                name={tab.icon}
                color={focused ? theme.colors.primary : theme.colors.onSurfaceVariant}
                size={24}
              />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
