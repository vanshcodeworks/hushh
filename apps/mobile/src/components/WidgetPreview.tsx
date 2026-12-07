import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';

export type WidgetKind = 'quick-voice' | 'inbox' | 'favourites';

export interface WidgetPreviewProps {
  kind: WidgetKind;
  /** Sender or selected contact shown in the preview. */
  contactName?: string;
  durationMs?: number;
  unread?: boolean;
}

/** Preview of what a HUSHH Widget looks like on the home screen. */
export function WidgetPreview({
  kind,
  contactName = 'no contact selected',
  durationMs = 0,
  unread = false,
}: WidgetPreviewProps): React.ReactElement {
  const theme = useTheme();
  const seconds = Math.round(durationMs / 1000);

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${kind} widget preview`}
      style={[
        styles.frame,
        { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.lg },
      ]}
    >
      <View style={styles.header}>
        <View style={[styles.lockup, { backgroundColor: theme.colors.accent }]} />
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          HUSHH
        </Text>
      </View>

      {kind === 'quick-voice' ? (
        <View style={styles.body}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {contactName}
          </Text>
          <View style={styles.row}>
            <View style={[styles.mic, { backgroundColor: theme.colors.accent }]} />
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              hold to record
            </Text>
          </View>
        </View>
      ) : null}

      {kind === 'inbox' ? (
        <View style={styles.body}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {contactName}
          </Text>
          <View style={styles.row}>
            <View style={[styles.play, { backgroundColor: theme.colors.accent }]} />
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              0:{String(seconds).padStart(2, '0')}
            </Text>
            {unread ? <View style={[styles.dot, { backgroundColor: theme.colors.accent }]} /> : null}
          </View>
        </View>
      ) : null}

      {kind === 'favourites' ? (
        <View style={styles.body}>
          <View style={styles.row}>
            {[0, 1, 2].map((index) => (
              <View
                key={index}
                style={[
                  styles.avatar,
                  { backgroundColor: theme.colors.elevated, borderRadius: theme.radius.sm },
                ]}
              />
            ))}
          </View>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            call · drop
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderWidth: 1,
    padding: 12,
    gap: 10,
    width: '100%',
    maxWidth: 320,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  lockup: { width: 14, height: 14, borderRadius: 4 },
  body: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mic: { width: 26, height: 26, borderRadius: 999 },
  play: { width: 22, height: 22, borderRadius: 999 },
  avatar: { width: 40, height: 40 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});