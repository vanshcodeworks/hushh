import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, EmptyState, LoadingSkeleton, ErrorState, ContactAvatar, EncryptedBadge } from '~/components';
import { useProfile } from '~/hooks/useProfile';

export default function ProfileScreen(): React.ReactElement {
  const theme = useTheme();
  const { me, status, error, logout } = useProfile();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      {status === 'pending' ? (
        <LoadingSkeleton width="100%" height={120} />
      ) : error ? (
        <ErrorState message="we could not load your profile." onRetry={() => undefined} offline />
      ) : me ? (
        <>
          <View style={styles.header}>
            <ContactAvatar displayName={me.displayName} avatarUrl={me.avatarUrl} size={72} />
            <View style={styles.headerText}>
              <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
                {me.displayName}
              </Text>
              <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>@{me.username}</Text>
            </View>
            <EncryptedBadge verified />
          </View>

          {me.status ? (
            <Text style={{ ...theme.typography.body, color: theme.colors.textPrimary }}>{me.status}</Text>
          ) : null}

          <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            {me.devices.length} device{me.devices.length === 1 ? '' : 's'} · availability {me.availability}
          </Text>

          <View style={styles.actions}>
            <HushButton label="security center" onPress={() => router.push('/security')} testID="profile-security" />
            <HushButton label="settings" onPress={() => router.push('/settings')} />
            <HushButton label="scan a contact" onPress={() => router.push('/scan')} variant="ghost" />
            <HushButton label="my QR code" onPress={() => router.push('/qr')} variant="ghost" />
          </View>
        </>
      ) : (
        <EmptyState
          title="not signed in"
          message="Sign in to see your profile."
          actionLabel="sign in"
          onAction={() => router.push('/(onboarding)/sign-in')}
        />
      )}

      <HushButton label="sign out" onPress={() => void logout()} variant="danger" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 12, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerText: { flex: 1, gap: 2 },
  actions: { gap: 8, marginTop: 8 },
});