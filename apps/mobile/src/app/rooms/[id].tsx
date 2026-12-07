import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useTheme } from '~/theme';
import { EmptyState, ErrorState, LoadingSkeleton, EncryptedBadge } from '~/components';
import { useRoom } from '~/hooks/useRoom';

export default function RoomScreen(): React.ReactElement {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string }>();
  const { room, members, status, error } = useRoom(params.id ?? '');

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      {status === 'pending' ? (
        <LoadingSkeleton width="100%" height={120} />
      ) : error ? (
        <ErrorState message="we could not load this room." onRetry={() => undefined} />
      ) : room === null ? (
        <EmptyState title="room not found" message="It may have been deleted or you left it." />
      ) : (
        <>
          <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
            {room.name}
          </Text>
          <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            {room.memberCount} of {room.maxMembers} members
            {room.encryptionReady ? '' : ' · group voice encryption not yet enabled'}
          </Text>
          <EncryptedBadge verified={room.encryptionReady} />

          {members.map((member) => (
            <View key={member.userId} style={styles.row}>
              <Text style={{ ...theme.typography.body, color: theme.colors.textPrimary }}>
                {member.displayName}
              </Text>
              <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {member.role} · {member.identityFingerprint.slice(0, 8)}…
              </Text>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10 },
  row: { gap: 2, paddingVertical: 6 },
});