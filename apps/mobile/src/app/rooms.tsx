import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, EmptyState, ErrorState, LoadingSkeleton, ConfirmationDialog } from '~/components';
import { useRooms } from '~/hooks/useRooms';
import { stateOf } from '@hushh/config';

export default function RoomsScreen(): React.ReactElement {
  const theme = useTheme();
  const { rooms, status, error, create, join, leave } = useRooms();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);

  if (stateOf('FEATURE_PRIVATE_ROOMS') === 'disabled') {
    return (
      <View style={[styles.center, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          title="rooms are unavailable"
          message="Private rooms stay off until the group encryption design is reviewed."
        />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        rooms
      </Text>
      <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        Small private groups. Voice messages in a room go to everyone in it.
      </Text>

      <TextInput
        accessibilityLabel="room name"
        placeholder="room name"
        placeholderTextColor={theme.colors.textSecondary}
        value={name}
        onChangeText={setName}
        style={[
          styles.input,
          { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
        ]}
      />
      <HushButton
        label="create room"
        disabled={name.trim().length === 0 || creating}
        loading={creating}
        onPress={async () => {
          setCreating(true);
          await create(name.trim());
          setCreating(false);
          setName('');
        }}
        testID="rooms-create"
      />

      {status === 'pending' ? (
        <LoadingSkeleton width="100%" height={88} />
      ) : error ? (
        <ErrorState message="we could not load your rooms." onRetry={() => undefined} />
      ) : rooms.length === 0 ? (
        <EmptyState title="no rooms" message="Create a room or accept an invitation to see it here." />
      ) : (
        rooms.map((room) => (
          <View key={room.id} style={[styles.card, { borderColor: theme.colors.border }]}>
            <Text style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>{room.name}</Text>
            <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              {room.memberCount} of {room.maxMembers} members
              {room.encryptionReady ? '' : ' · group encryption not enabled'}
            </Text>
            <HushButton label="open" size="sm" variant="ghost" onPress={() => router.push(`/rooms/${room.id}`)} />
            <HushButton label="leave" size="sm" variant="ghost" onPress={() => void leave(room.id)} />
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, minHeight: 48 },
  card: { gap: 6, borderWidth: 1, borderRadius: 16, padding: 12 },
});