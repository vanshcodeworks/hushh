import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, EmptyState, LoadingSkeleton, ErrorState, EncryptedBadge } from '~/components';
import { stateOf } from '@hushh/config';
import { useHome } from '~/hooks/useHome';

export default function HomeScreen(): React.ReactElement {
  const theme = useTheme();
  const { favourites, recent, availability, status, error, offline, toggleAvailability } = useHome();
  void offline;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <View>
          <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
            HUSHH
          </Text>
          <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            voice, not noise.
          </Text>
        </View>
        <HushButton
          label={availability === 'available' ? 'available' : 'unavailable'}
          onPress={() => void toggleAvailability()}
          variant={availability === 'available' ? 'primary' : 'ghost'}
          size="sm"
          accessibilityHint="controls who may call you right now"
        />
      </View>

      <View style={styles.actions}>
        <HushButton label="new drop" onPress={() => router.push('/conversation/new')} testID="home-new-drop" />
        <HushButton label="quick call" onPress={() => router.push('/call/new')} variant="secondary" />
      </View>

      <Text style={{ ...theme.typography.heading, color: theme.colors.textPrimary, marginTop: 8 }}>
        circle
      </Text>
      {status === 'pending' ? (
        <View style={styles.stack}>
          <LoadingSkeleton width="100%" height={64} />
          <LoadingSkeleton width="100%" height={64} />
        </View>
      ) : error ? (
        <ErrorState message="we could not load your circle." onRetry={() => undefined} offline />
      ) : favourites.length === 0 ? (
        <EmptyState
          title="no favourites yet"
          message="Add people to your circle for one-tap calls and drops."
          actionLabel="add contact"
          onAction={() => router.push('/qr')}
        />
      ) : (
        favourites.map((contact) => (
          <HushButton
            key={contact.id}
            label={contact.displayName}
            onPress={() => router.push(`/conversation/${contact.id}`)}
            variant="ghost"
          />
        ))
      )}

      <View style={styles.rows}>
        <Text style={{ ...theme.typography.heading, color: theme.colors.textPrimary, marginTop: 8 }}>
          recent
        </Text>
        <HushButton label="walkie" onPress={() => router.push('/walkie')} variant="ghost" />
        <HushButton label="capsules" onPress={() => router.push('/capsules')} variant="ghost" />
        <HushButton label="wave" onPress={() => router.push('/wave')} variant="ghost" />
        <HushButton label="rooms" onPress={() => router.push('/rooms')} variant="ghost" />
        <HushButton label="security" onPress={() => router.push('/security')} variant="ghost" />
        <HushButton label="settings" onPress={() => router.push('/settings')} variant="ghost" />
        {stateOf('FEATURE_WALKIE') === 'experimental' ? (
          <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            walkie is experimental
          </Text>
        ) : null}
      </View>

      {recent.length > 0 ? (
        <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {recent.length} conversations
        </Text>
      ) : null}
      <EncryptedBadge verified={false} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 10, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actions: { flexDirection: 'row', gap: 10 },
  rows: { gap: 8, marginTop: 10 },
  stack: { gap: 8 },
});