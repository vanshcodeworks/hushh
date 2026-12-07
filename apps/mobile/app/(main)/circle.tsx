/**
 * Circle: every contact, favourites first, with the real Trust Check state
 * (verified / identity changed / not verified) and real block + favourite calls.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ContactAvatar, EmptyState, ErrorState, EncryptedBadge } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useResource } from '../_layout';
import { listContacts, setBlocked, updateContact } from '~/services/contacts';
import { errorMessage } from '~/services/api-client';
import type { Contact } from '@hushh/contracts';

type Filter = 'all' | 'favourites' | 'unverified' | 'blocked';

export default function CircleRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const contacts = useResource(['contacts'], listContacts);

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = useMemo(() => {
    const items = contacts.data ?? [];
    const byFilter = items.filter((contact) => {
      if (filter === 'favourites') return contact.isFavourite;
      if (filter === 'unverified') return !contact.verified;
      if (filter === 'blocked') return contact.isBlocked;
      return !contact.isBlocked;
    });
    const needle = query.trim().toLowerCase();
    if (!needle) return byFilter;
    return byFilter.filter(
      (contact) =>
        contact.displayName.toLowerCase().includes(needle) || contact.username.toLowerCase().includes(needle),
    );
  }, [contacts.data, filter, query]);

  const toggleFavourite = async (contact: Contact): Promise<void> => {
    setBusyId(contact.id);
    setNotice(null);
    try {
      await updateContact(contact.id, { isFavourite: !contact.isFavourite });
      contacts.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  const toggleBlock = async (contact: Contact): Promise<void> => {
    setBusyId(contact.id);
    setNotice(null);
    try {
      await setBlocked(contact.id, !contact.isBlocked);
      contacts.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        circle
      </Text>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="show your invite QR code"
          onPress={() => router.push('/qr/index')}
          style={[styles.action, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            my invite QR
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="scan a contact QR code"
          onPress={() => router.push('/scan/index')}
          style={[styles.action, { borderColor: theme.colors.accent, backgroundColor: theme.colors.surface }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
            scan QR
          </Text>
        </Pressable>
      </View>

      <TextInput
        accessibilityLabel="search contacts"
        placeholder="search your circle"
        placeholderTextColor={theme.colors.textSecondary}
        value={query}
        onChangeText={setQuery}
        style={[styles.search, { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface }]}
      />

      <View style={styles.filters}>
        {(['all', 'favourites', 'unverified', 'blocked'] as const).map((option) => (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === option }}
            accessibilityLabel={`filter ${option}`}
            onPress={() => setFilter(option)}
            style={[
              styles.chip,
              {
                backgroundColor: filter === option ? theme.colors.accent : theme.colors.surface,
                borderColor: filter === option ? theme.colors.accent : theme.colors.border,
              },
            ]}
          >
            <Text
              allowFontScaling
              style={{
                ...theme.typography.caption,
                color: filter === option ? theme.colors.background : theme.colors.textSecondary,
              }}
            >
              {option}
            </Text>
          </Pressable>
        ))}
      </View>

      <NoticeBanner text={notice ?? ''} />

      {contacts.loading ? <LoadingBlock rows={4} /> : null}
      {!contacts.loading && contacts.offline ? (
        <ErrorState offline message="You are offline. Your circle cannot be loaded right now." onRetry={contacts.reload} />
      ) : null}
      {!contacts.loading && !contacts.offline && contacts.error ? (
        <ErrorState message={contacts.error} onRetry={contacts.reload} />
      ) : null}
      {!contacts.loading && !contacts.offline && !contacts.error && visible.length === 0 ? (
        <EmptyState
          title={query ? 'no match' : 'your circle is empty'}
          message={
            query
              ? 'No contact matches that search.'
              : 'Add someone by scanning their invite QR code, or by username from their contact card.'
          }
          actionLabel="scan a QR code"
          onAction={() => router.push('/scan/index')}
        />
      ) : null}

      {visible.map((contact) => (
        <Pressable
          key={contact.id}
          accessibilityRole="button"
          accessibilityLabel={`open ${contact.displayName}`}
          onPress={() => router.push(`/contacts/${contact.id}`)}
          style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        >
          <ContactAvatar
            displayName={contact.displayName}
            avatarUrl={contact.avatarUrl}
            size={48}
            verified={contact.verified}
            availability={contact.availability === 'available' ? 'available' : 'offline'}
          />
          <View style={styles.rowText}>
            <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              {contact.displayName} {contact.isFavourite ? '★' : ''}
            </Text>
            <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              @{contact.username}
              {contact.fingerprintChanged ? ' · identity changed' : ''}
              {contact.isBlocked ? ' · blocked' : ''}
            </Text>
          </View>
          <EncryptedBadge verified={contact.verified} />
          <View style={styles.rowActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={contact.isFavourite ? `remove ${contact.displayName} from favourites` : `add ${contact.displayName} to favourites`}
              disabled={busyId === contact.id}
              onPress={() => void toggleFavourite(contact)}
              style={styles.smallAction}
            >
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.secondary }}>
                {contact.isFavourite ? 'unpin' : 'pin'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={contact.isBlocked ? `unblock ${contact.displayName}` : `block ${contact.displayName}`}
              disabled={busyId === contact.id}
              onPress={() => void toggleBlock(contact)}
              style={styles.smallAction}
            >
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                {contact.isBlocked ? 'unblock' : 'block'}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1, borderWidth: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  search: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 48 },
  filters: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 20, padding: 12 },
  rowText: { flex: 1, gap: 2 },
  rowActions: { flexDirection: 'row', gap: 4 },
  smallAction: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 },
});