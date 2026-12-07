import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '~/theme';

export interface BottomSheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Optional primary action rendered pinned to the bottom. */
  actionLabel?: string;
  onAction?: () => void;
}

export function BottomSheet({
  visible,
  title,
  onClose,
  children,
  actionLabel,
  onAction,
}: BottomSheetProps): React.ReactElement | null {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityLabel="close sheet"
        accessibilityRole="button"
        style={[styles.backdrop, { backgroundColor: theme.colors.overlay }]}
        onPress={onClose}
      />
      <View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            backgroundColor: theme.colors.background,
            paddingBottom: insets.bottom + 16,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: theme.colors.textSecondary }]} />
        <Text
          accessibilityRole="header"
          allowFontScaling
          style={{ ...theme.typography.heading, color: theme.colors.textPrimary, paddingBottom: 8 }}
        >
          {title}
        </Text>
        <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            onPress={onAction}
            style={({ pressed }) => [
              styles.action,
              { backgroundColor: theme.colors.accent, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.background }}>
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingTop: 10,
    paddingHorizontal: 20,
    maxHeight: '85%',
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 12 },
  content: { paddingBottom: 12, gap: 10 },
  action: {
    minHeight: 52,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});