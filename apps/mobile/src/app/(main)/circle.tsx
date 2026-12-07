import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import {
  HushButton,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  ContactAvatar,
  EncryptedBadge,
} from '~/components';
import { useContacts } from '~/hooks/useContacts';
import { stateOf } from '@hushh/config';

export default function CircleScreen(): React.ReactElement {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const { contacts, status, error } = useContacts();

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return contacts.filter((contact) => {
      if (favouritesOnly && !contact.isFavourite) return false;
      if (!needle) return true;
      return (
        contact.displayName.toLowerCase().includes(needle) ||
        contact.username.toLowerCase().includes(needle)
      );
    });
  }, [contacts, favouritesOnly, query]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, padding: 16, gap: 10 }}>
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        circle
      </Text>

      <TextInput
        accessibilityLabel="search contacts"
        placeholder="search your circle"
        placeholderTextColor={theme.colors.textSecondary}
        value={query}
        onChangeText={setQuery}
        style={[
          styles.input,
          { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
        ]}
      />

      <View style={styles.filters}>
        <HushButton
          label="all"
          onPress={() => setFavouritesOnly(false)}
          variant={favouritesOnly ? 'ghost' : 'primary'}
          size="sm"
          haptic={false}
        />
        <HushButton
          label="favourites"
          onPress={() => setFavouritesOnly(true)}
          variant={favouritesOnly ? 'primary' : 'ghost'}
          size="sm"
          haptic={false}
        />
        <HushButton label="invite" onPress={() => router.push('/qr')} size="sm" variant="secondary" />
      </View>

      {status === 'pending' ? (
        <View style={styles.stack}>
          <LoadingSkeleton width="100%" height={56} />
          <LoadingSkeleton width="100%" height={56} />
        </View>
      ) : error ? (
        <ErrorState message="we could not load your circle." onRetry={() => undefined} offline />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={favouritesOnly ? 'no favourites yet' : 'no contacts yet'}
          message="Add people by scanning their QR code or by username."
          actionLabel="invite a contact"
          onAction={() => router.push('/qr')}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <View style={[styles.row, { borderColor: theme.colors.border }]}>
              <ContactAvatar
                displayName={item.displayName}
                avatarUrl={item.avatarUrl}
                availability={item.availability as 'available' | 'busy' | 'offline' | 'hidden'}
                verified={item.verified}
              />
              <View style={styles.rowText}>
                <Text numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                  {item.displayName}
                </Text>
                <Text numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  @{item.username} {item.isFavourite ? '· favourite' : ''}
                </Text>
                {item.fingerprintChanged ? (
                  <Text style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                    identity changed — verify again
                  </Text>
                ) : null}
              </View>
              <EncryptedBadge verified={item.verified} />
              <HushButton
                label="open"
                onPress={() => router.push(`/contacts/${item.id}`)}
                size="sm"
                variant="ghost"
                haptic={false}
              />
            </View>
          )}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          contentContainerStyle={{ paddingBottom: 30 }}
        />
      )}

      {stateOf('FEATURE_PRIVATE_ROOMS') !== 'disabled' ? (
        <HushButton label="rooms" onPress={() => router.push('/rooms')} variant="ghost" />
      ) : (
        <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          rooms are experimental and disabled by default
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, minHeight: 48 },
  filters: { flexDirection: 'row', gap: 8 },
  stack: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, paddingVertical: 8 },
  rowText: { flex: 1, gap: 2 },
});