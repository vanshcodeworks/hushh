import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, EmptyState, ErrorState, LoadingSkeleton, EncryptedBadge } from '~/components';
import { useCapsules } from '~/hooks/useCapsules';

/**
 * Capsules: scheduled voice messages. Only ciphertext is stored; the schedule is
 * metadata the server needs to deliver it.
 */
export default function CapsulesScreen(): React.ReactElement {
  const theme = useTheme();
  const { capsules, status, error, cancel } = useCapsules();
  const [cancelling, setCancelling] = useState<string | null>(null);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        capsules
      </Text>
      <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        Record a voice message now, deliver it later. Only the ciphertext is stored.
      </Text>

      {status === 'pending' ? (
        <LoadingSkeleton width="100%" height={88} />
      ) : error ? (
        <ErrorState message="we could not load your capsules." onRetry={() => undefined} />
      ) : capsules.length === 0 ? (
        <EmptyState
          title="no capsules scheduled"
          message="Schedule a birthday or a good-morning voice message."
          actionLabel="record a capsule"
          onAction={() => router.push('/conversation/new')}
        />
      ) : (
        capsules.map((capsule) => (
          <View key={capsule.id} style={[styles.card, { borderColor: theme.colors.border }]}>
            <EncryptedBadge verified />
            <Text style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              {capsule.status}
            </Text>
            <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              delivers {new Date(capsule.deliverAt).toLocaleString()} ({capsule.timezone})
            </Text>
            {capsule.status === 'scheduled' ? (
              <HushButton
                label="cancel"
                size="sm"
                variant="ghost"
                onPress={() => {
                  setCancelling(capsule.id);
                  void cancel(capsule.id);
                }}
              />
            ) : null}
            {cancelling === capsule.id ? (
              <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                cancelled
              </Text>
            ) : null}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10, paddingBottom: 40 },
  card: { gap: 6, borderWidth: 1, borderRadius: 16, padding: 12 },
});