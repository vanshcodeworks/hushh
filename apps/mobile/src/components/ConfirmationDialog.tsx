import React from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';
import { HushButton } from './HushButton';

export interface ConfirmationDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Explicit confirmation phrases, e.g. "REVOKE" or "DELETE_ACCOUNT". */
  confirmationPhrase?: string;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmationDialog({
  visible,
  title,
  message,
  confirmLabel = 'confirm',
  cancelLabel = 'cancel',
  destructive = false,
  confirmationPhrase,
  confirmDisabled = false,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps): React.ReactElement {
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.center}>
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: destructive ? theme.colors.error : theme.colors.outlineVariant,
              borderRadius: theme.radius['2xl'],
            },
          ]}
        >
          <Text
            accessibilityRole="header"
            allowFontScaling
            style={[theme.typography['headline-md'], { color: theme.colors.onSurface }]}
          >
            {title}
          </Text>
          <Text allowFontScaling style={[theme.typography['body-md'], { color: theme.colors.onSurfaceVariant }]}>
            {message}
          </Text>
          {confirmationPhrase ? (
            <Text
              allowFontScaling
              style={[theme.typography['mono-md'], { color: theme.colors.error, textTransform: 'uppercase' }]}
            >
              type {confirmationPhrase} to confirm
            </Text>
          ) : null}
          <View style={styles.actions}>
            <HushButton label={cancelLabel} onPress={onCancel} variant="ghost" size="sm" />
            <HushButton
              label={confirmLabel}
              onPress={onConfirm}
              variant={destructive ? 'danger' : 'primary'}
              size="sm"
              disabled={confirmDisabled}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { gap: 12, borderWidth: 1, padding: 20, width: '100%' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
});