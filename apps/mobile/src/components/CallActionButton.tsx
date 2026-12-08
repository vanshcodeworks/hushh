import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '~/theme';
import { AnimatedPressable, usePressScale } from './press';
import { IconGlyph, type IconName } from './IconGlyph';

export type CallActionKind = 'mute' | 'speaker' | 'bluetooth' | 'end' | 'answer' | 'reply' | 'keypad';

export interface CallActionButtonProps {
  kind: CallActionKind;
  active?: boolean;
  onPress: () => void;
  label?: string;
  /** Optional caption rendered under the control (calling screen). */
  caption?: string;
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

/** Map each action to a glyph from the set; unmapped kinds fall back to a dot. */
const GLYPH: Partial<Record<CallActionKind, IconName>> = {
  mute: 'mic',
  answer: 'phone',
  end: 'phone-off',
  reply: 'reply',
};

/** Active/on state uses primary; destructive actions use error; answer uses success. */
export function CallActionButton({
  kind,
  active = false,
  onPress,
  label,
  caption,
  style,
  testID,
}: CallActionButtonProps): React.ReactElement {
  const theme = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale();
  const destructive = kind === 'end';
  const good = kind === 'answer';
  const solid = destructive || good || active;

  const background = destructive
    ? theme.colors.error
    : good
      ? theme.colors.success
      : active
        ? theme.colors.primary
        : theme.colors.surfaceElevated;
  const foreground = destructive
    ? theme.colors.onError
    : good
      ? theme.colors.onSuccess
      : active
        ? theme.colors.onPrimary
        : theme.colors.onSurface;

  return (
    <View style={[styles.column, style]}>
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={label ?? LABELS[kind]}
        accessibilityState={{ selected: active }}
        testID={testID}
        onPress={() => {
          void Haptics.impactAsync(kind === 'end' ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Medium);
          onPress();
        }}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={[
          styles.button,
          { backgroundColor: background, borderWidth: solid ? 0 : 1, borderColor: theme.colors.outlineVariant },
          animatedStyle,
        ]}
      >
        {GLYPH[kind] ? (
          <IconGlyph name={GLYPH[kind]!} size={24} color={foreground} />
        ) : (
          <View style={[styles.dot, { backgroundColor: foreground }]} />
        )}
      </AnimatedPressable>
      {caption ? (
        <Text
          allowFontScaling
          numberOfLines={1}
          style={[theme.typography['label-sm'], { color: active ? theme.colors.primary : theme.colors.onSurfaceVariant }]}
        >
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'center', gap: 6 },
  button: {
    width: 60,
    height: 60,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 18, height: 18, borderRadius: 4 },
});