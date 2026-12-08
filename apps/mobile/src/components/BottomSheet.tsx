import React, { useEffect } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '~/theme';
import { HushButton } from './HushButton';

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
  const enter = useSharedValue(0);

  useEffect(() => {
    if (!visible) return;
    enter.value = 0;
    enter.value = withTiming(1, {
      duration: theme.motion.sheetEnter.duration,
      easing: Easing.bezier(...theme.motion.sheetEnter.easing),
    });
  }, [visible, enter, theme.motion.sheetEnter]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - enter.value) * 40 }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: enter.value,
  }));

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
        <Pressable
          accessibilityLabel="close sheet"
          accessibilityRole="button"
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(22,24,29,0.4)' }]}
          onPress={onClose}
        />
      </Animated.View>

      <Animated.View
        accessibilityViewIsModal
        style={[
          sheetStyle,
          styles.sheet,
          {
            backgroundColor: theme.colors.surface,
            paddingBottom: insets.bottom + theme.spacing.lg,
            borderColor: theme.colors.outlineVariant,
            borderTopLeftRadius: theme.radius['2xl'],
            borderTopRightRadius: theme.radius['2xl'],
          },
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: theme.colors.onSurfaceVariant }]} />
        <Text
          accessibilityRole="header"
          allowFontScaling
          style={[
            theme.typography['headline-md'],
            { color: theme.colors.onSurface, paddingBottom: theme.spacing.sm },
          ]}
        >
          {title}
        </Text>
        <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
        {actionLabel && onAction ? (
          <HushButton
            label={actionLabel}
            onPress={onAction}
            style={{ marginTop: theme.spacing.sm }}
          />
        ) : null}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: '85%',
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 12, opacity: 0.4 },
  content: { paddingBottom: 12, gap: 10 },
});