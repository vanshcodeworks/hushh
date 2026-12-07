import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { StyleProp, ViewStyle } from 'react-native';
import { useTheme } from '~/theme';

export type CallActionKind = 'mute' | 'speaker' | 'bluetooth' | 'end' | 'answer' | 'reply' | 'keypad';

export interface CallActionButtonProps {
  kind: CallActionKind;
  active?: boolean;
  onPress: () => void;
  label?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const LABELS: Record<CallActionKind, string> = {
  mute: 'mute microphone',
  speaker: 'speakerphone',
  bluetooth: 'bluetooth audio',
  end: 'end call',
  answer: 'answer call',
  reply: 'reply with voice',
  keypad: 'dial pad',
};

/** Active/on state uses the accent; destructive actions use danger. */
export function CallActionButton({
  kind,
  active = false,
  onPress,
  label,
  style,
  testID,
}: CallActionButtonProps): React.ReactElement {
  const theme = useTheme();
  const destructive = kind === 'end';
  const good = kind === 'answer';
  const background = destructive
    ? theme.colors.danger
    : good
      ? theme.colors.success
      : active
        ? theme.colors.accent
        : theme.colors.surface;
  const foreground = destructive || good ? theme.colors.background : theme.colors.textPrimary;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? LABELS[kind]}
      accessibilityState={{ selected: active, disabled: false }}
      testID={testID}
      onPress={() => {
        void Haptics.impactAsync(kind === 'end' ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Medium);
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: background,
          opacity: pressed ? 0.85 : 1,
          borderWidth: destructive || good ? 0 : 1,
          borderColor: active ? theme.colors.accent : theme.colors.border,
        },
        style,
      ]}
    >
      <View style={[styles.icon, { backgroundColor: foreground }]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 60,
    height: 60,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: { width: 18, height: 18, borderRadius: 4 },
});