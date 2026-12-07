import React from 'react';
import { Stack } from 'expo-router';
import { useTheme } from '~/theme';

export default function OnboardingLayout(): React.ReactElement {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: theme.colors.background },
      }}
    />
  );
}