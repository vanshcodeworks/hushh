import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';
import { HushButton } from './HushButton';
import { IconGlyph } from './IconGlyph';

export type PermissionKind = 'microphone' | 'notifications' | 'camera' | 'battery';

const COPY: Record<PermissionKind, { title: string; body: string; action: string }> = {
  microphone: {
    title: 'microphone access',
    body: 'The microphone is used only while you record a Drop, answer a call or hold Walkie. Nothing is recorded in the background.',
    action: 'allow microphone',
  },
  notifications: {
    title: 'notifications',
    body: 'Notifications only tell you that something arrived — never the content of a Drop.',
    action: 'allow notifications',
  },
  camera: {
    title: 'camera access',
    body: 'The camera is used only when you scan a contact QR code for Trust Check.',
    action: 'allow camera',
  },
  battery: {
    title: 'background reliability',
    body: 'Disabling battery optimisation keeps call alerts and widget updates reliable.',
    action: 'open settings',
  },
};

export interface PermissionScreenProps {
  kind: PermissionKind;
  onRequest: () => void;
  onSkip?: () => void;
  blocked?: boolean;
}

export function PermissionScreen({
  kind,
  onRequest,
  onSkip,
  blocked = false,
}: PermissionScreenProps): React.ReactElement {
  const theme = useTheme();
  const copy = COPY[kind];
  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.glyph,
          {
            borderColor: theme.colors.primary,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.full,
          },
        ]}
      >
        <IconGlyph name="mic" size={30} color={theme.colors.primary} />
      </View>
      <Text
        accessibilityRole="header"
        allowFontScaling
        style={[theme.typography['headline-md'], { color: theme.colors.onBackground, textAlign: 'center' }]}
      >
        {copy.title}
      </Text>
      <Text
        allowFontScaling
        style={[
          theme.typography['body-md'],
          { color: theme.colors.onSurfaceVariant, textAlign: 'center', maxWidth: 320 },
        ]}
      >
        {copy.body}
      </Text>
      {blocked ? (
        <Text
          allowFontScaling
          style={[
            theme.typography['label-sm'],
            { color: theme.colors.error, textAlign: 'center', maxWidth: 320 },
          ]}
        >
          Permissions are blocked in system settings. Open HUSSH settings to change this.
        </Text>
      ) : null}
      <HushButton label={copy.action} onPress={onRequest} />
      {onSkip ? <HushButton label="not now" onPress={onSkip} variant="ghost" size="sm" haptic={false} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32, flex: 1 },
  glyph: {
    width: 64,
    height: 64,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});