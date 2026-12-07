import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { EmptyState } from '~/components';
import { useNotificationHistory } from '~/hooks/useNotificationHistory';

/**
 * Notification history. Payloads are generic — the list shows what arrived, never
 * what it said. Audio is decrypted only inside the conversation.
 */
export default function NotificationsScreen(): React.ReactElement {
  const theme = useTheme();
  const { entries, offline } = useNotificationHistory();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        notifications
      </Text>
      <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        HUSHH notifications never include your message content.
      </Text>

      {offline ? (
        <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          offline — earlier notifications may be missing
        </Text>
      ) : null}

      {entries.length === 0 ? (
        <EmptyState
          title="nothing yet"
          message="When a drop, ping or call arrives it will be listed here with its time only."
        />
      ) : (
        entries.map((entry) => (
          <View key={entry.id} style={[styles.row, { borderColor: theme.colors.border }]}>
            <Text style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>{entry.label}</Text>
            <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              {new Date(entry.at).toLocaleString()}
            </Text>
            <View style={styles.action} />
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10 },
  row: { gap: 2, borderBottomWidth: 1, paddingVertical: 8 },
  action: { flexDirection: 'row' },
});