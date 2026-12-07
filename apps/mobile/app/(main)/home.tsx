/**
 * HUSHH Home: availability, Quick call, Quick Drop, recent conversations,
 * favourites and recent capsules. Every control calls a service or navigates.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { isEnabled } from '@hushh/config';
import {
  BottomSheet,
  ContactAvatar,
  EmptyState,
  EncryptedBadge,
  ErrorState,
  HushButton,
  WidgetPreview,
} from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, unavailableMessage, useResource } from '../_layout';
import { getMe, updateMe } from '~/services/auth';
import { listContacts } from '~/services/contacts';
import { listCapsules } from '~/services/capsules';
import { flushOutbox, pendingCount } from '~/services/outbox';
import { startCall } from '~/services/calls';
import { errorMessage } from '~/services/api-client';
import type { Contact } from '@hushh/contracts';

type SheetFor = 'call' | 'drop' | null;

export default function HomeRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();

  const me = useResource(['me'], getMe);
  const contacts = useResource(['contacts'], listContacts);
  const capsules = useResource(['capsules'], listCapsules);
  const outbox = useResource(['outbox', 'pending'], pendingCount);

  const [sheetFor, setSheetFor] = useState<SheetFor>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loading = me.loading || contacts.loading || capsules.loading;
  const offline = me.offline || contacts.offline || capsules.offline;
  const failure = me.error ?? contacts.error ?? capsules.error;

  const contactList = useMemo<Contact[]>(() => contacts.data ?? [], [contacts.data]);
  const recent = useMemo(
    () =>
      [...contactList]
        .filter((contact) => !contact.isBlocked)
        .sort((a, b) => (b.lastContactAt ?? '').localeCompare(a.lastContactAt ?? ''))
        .slice(0, 5),
    [contactList],
  );
  const favourites = useMemo(() => contactList.filter((contact) => contact.isFavourite), [contactList]);
  const capsuleList = useMemo(() => (capsules.data ?? []).slice(0, 3), [capsules.data]);

  const availability = me.data?.availability ?? 'hidden';

  const toggleAvailability = async (): Promise<void> => {
    const next = availability === 'available' ? 'hidden' : 'available';
    setBusy(true);
    setNotice(null);
    try {
      await updateMe({ availability: next });
      me.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const quickCall = async (contact: Contact): Promise<void> => {
    if (!isEnabled('FEATURE_CALLS')) {
      setNotice(unavailableMessage('FEATURE_CALLS', 'Calls'));
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const call = await startCall({ calleeId: contact.userId });
      setSheetFor(null);
      router.push(`/call/${call.id}`);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const quickDrop = (contact: Contact): void => {
    setSheetFor(null);
    router.push(`/conversation/${contact.id}?record=1`);
  };

  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <LoadingBlock rows={4} />
      </View>
    );
  }

  if (offline) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <ErrorState offline message="You are offline. HUSHH cannot load your home screen." onRetry={() => {
          me.reload();
          contacts.reload();
          capsules.reload();
        }} />
      </View>
    );
  }

  if (failure) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <ErrorState message={failure} onRetry={() => {
          me.reload();
          contacts.reload();
          capsules.reload();
        }} />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
          >
            {me.data?.displayName ?? 'HUSHH'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            availability: {availability}
          </Text>
        </View>
        <HushButton
          label={availability === 'available' ? 'go hidden' : 'go available'}
          size="sm"
          variant="secondary"
          loading={busy}
          onPress={() => {
            void toggleAvailability();
          }}
        />
      </View>

      <View style={styles.actions}>
        <HushButton
          label="quick call"
          variant="secondary"
          onPress={() => {
            if (!isEnabled('FEATURE_CALLS')) {
              setNotice(unavailableMessage('FEATURE_CALLS', 'Calls'));
              return;
            }
            setSheetFor('call');
          }}
        />
        <HushButton
          label="quick drop"
          onPress={() => {
            if (!isEnabled('FEATURE_VOICE_DROPS')) {
              setNotice(unavailableMessage('FEATURE_VOICE_DROPS', 'Voice Drops'));
              return;
            }
            setSheetFor('drop');
          }}
        />
      </View>

      <NoticeBanner text={notice ?? ''} />

      {(outbox.data ?? 0) > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="retry sending queued drops"
          onPress={() => {
            void flushOutbox().then(() => outbox.reload());
          }}
          style={[styles.outbox, { borderColor: theme.colors.secondary, backgroundColor: theme.colors.surface }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {outbox.data} drop{outbox.data === 1 ? '' : 's'} waiting to send
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.secondary }}>
            tap to retry
          </Text>
        </Pressable>
      ) : null}

      <View style={styles.sections}>
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          recent conversations
        </Text>
        {recent.length === 0 ? (
          <EmptyState
            title="no conversations yet"
            message="Add a contact with a QR code or a username, then send your first Drop."
            actionLabel="scan a QR code"
            onAction={() => router.push('/scan/index')}
            secondaryActionLabel="show your invite QR"
            onSecondaryAction={() => router.push('/qr/index')}
          />
        ) : (
          recent.map((contact) => (
            <ContactRow
              key={contact.id}
              contact={contact}
              onPress={() => router.push(`/conversation/${contact.id}`)}
              onCall={() => {
                if (!isEnabled('FEATURE_CALLS')) {
                  setNotice(unavailableMessage('FEATURE_CALLS', 'Calls'));
                  return;
                }
                void quickCall(contact);
              }}
            />
          ))
        )}

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary, marginTop: 8 }}>
          favourites
        </Text>
        {favourites.length === 0 ? (
          <EmptyState
            title="no favourites"
            message="Mark a contact as a favourite from their contact card to pin them here."
            actionLabel="open circle"
            onAction={() => router.push('/(main)/circle')}
          />
        ) : (
          favourites.map((contact) => (
            <ContactRow
              key={`fav-${contact.id}`}
              contact={contact}
              onPress={() => router.push(`/conversation/${contact.id}`)}
              onCall={() => void quickCall(contact)}
            />
          ))
        )}

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary, marginTop: 8 }}>
          recent capsules
        </Text>
        {capsuleList.length === 0 ? (
          <EmptyState
            title="no capsules"
            message="Capsules let you schedule a Drop to arrive at a exact moment."
            actionLabel="open capsules"
            onAction={() => router.push('/capsules')}
          />
        ) : (
          capsuleList.map((capsule) => (
            <Pressable
              key={capsule.id}
              accessibilityRole="button"
              accessibilityLabel={`capsule for ${capsule.note ?? 'a contact'}, status ${capsule.status}`}
              onPress={() => router.push('/capsules')}
              style={[styles.capsuleRow, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
            >
              <View style={styles.capsuleText}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                  {capsule.note ?? 'scheduled drop'}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {capsule.status} · delivers {new Date(capsule.deliverAt).toLocaleString()} · {capsule.timezone}
                </Text>
              </View>
              <EncryptedBadge verified />
            </Pressable>
          ))
        )}

        <WidgetPreview kind="favourites" unread={(outbox.data ?? 0) > 0} />
      </View>

      <BottomSheet
        visible={sheetFor !== null}
        title={sheetFor === 'call' ? 'call who?' : 'send a drop to'}
        onClose={() => setSheetFor(null)}
      >
        {contactList.filter((contact) => !contact.isBlocked).length === 0 ? (
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            You have no contacts yet. Scan someone's invite QR to add them.
          </Text>
        ) : (
          contactList
            .filter((contact) => !contact.isBlocked)
            .map((contact) => (
              <Pressable
                key={contact.id}
                accessibilityRole="button"
                accessibilityLabel={`${contact.displayName}${contact.verified ? ', verified' : ''}`}
                disabled={busy}
                onPress={() => {
                  if (sheetFor === 'call') void quickCall(contact);
                  else quickDrop(contact);
                }}
                style={[styles.sheetRow, { borderColor: theme.colors.border }]}
              >
                <ContactAvatar displayName={contact.displayName} size={40} verified={contact.verified} />
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
                  {contact.displayName}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  @{contact.username}
                </Text>
              </Pressable>
            ))
        )}
      </BottomSheet>
    </View>
  );
}

function ContactRow({
  contact,
  onPress,
  onCall,
}: {
  contact: Contact;
  onPress: () => void;
  onCall: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`open conversation with ${contact.displayName}`}
      onPress={onPress}
      style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
    >
      <ContactAvatar
        displayName={contact.displayName}
        avatarUrl={contact.avatarUrl}
        size={44}
        verified={contact.verified}
        availability={contact.availability === 'available' ? 'available' : 'offline'}
      />
      <View style={styles.rowText}>
        <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          {contact.displayName}
        </Text>
        <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {contact.fingerprintChanged ? 'identity changed — verify again' : contact.status ?? '@' + contact.username}
        </Text>
      </View>
      <EncryptedBadge verified={contact.verified} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`call ${contact.displayName}`}
        onPress={onCall}
        style={styles.callButton}
      >
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
          call
        </Text>
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8 },
  headerText: { flex: 1, gap: 2 },
  actions: { flexDirection: 'row', gap: 12 },
  outbox: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 4 },
  sections: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  rowText: { flex: 1, gap: 2 },
  callButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  capsuleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  capsuleText: { flex: 1, gap: 2 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 10 },
});