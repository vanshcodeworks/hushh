/**
 * Walkie: hold-to-talk over a live session.
 *
 * The rollout state is read from @hushh/config, never assumed. Walkie's delivery
 * job is not implemented in this build, so the screen says that plainly and
 * offers the shipped alternatives instead of a dead button: a real encrypted
 * call and a real private room.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import { ContactAvatar, EmptyState, ErrorState } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useResource } from './_layout';
import { startCall } from '~/services/calls';
import { listContacts } from '~/services/contacts';
import { errorMessage } from '~/services/api-client';
import { unavailableMessage } from './_layout';
import type { Contact } from '@hushh/contracts';

export default function WalkieRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const contacts = useResource(['contacts'], listContacts);

  const walkieState = stateOf('FEATURE_WALKIE');
  const available = walkieState === 'available';
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const list = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);

  const startCallWith = async (contact: Contact): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const call = await startCall({ calleeId: contact.userId });
      router.push(`/call/${call.id}`);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        walkie
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        rollout state: {walkieState}
      </Text>

      <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          {available ? 'walkie is live' : 'walkie is not available yet'}
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
          {available
            ? 'Hold the record button in a conversation for the same hands-free flow; Walkie adds a persistent low-latency session on top of it.'
            : `${unavailableMessage('FEATURE_WALKIE', 'Walkie')} The live session and its delivery job are not implemented, so no microphone session is started here.`}
        </Text>
      </View>

      <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

      {contacts.loading ? <LoadingBlock rows={3} /> : null}
      {!contacts.loading && contacts.offline ? (
        <ErrorState offline message="You are offline. Your circle cannot be loaded right now." onRetry={contacts.reload} />
      ) : null}
      {!contacts.loading && !contacts.offline && contacts.error ? (
        <ErrorState message={contacts.error} onRetry={contacts.reload} />
      ) : null}
      {!contacts.loading && !contacts.offline && !contacts.error && list.length === 0 ? (
        <EmptyState
          title="no one to talk to"
          message="Add a contact, then use an encrypted call or a private room until Walkie ships."
          actionLabel="open circle"
          onAction={() => router.push('/(main)/circle')}
        />
      ) : null}

      {list.map((contact) => (
        <Pressable
          key={contact.id}
          accessibilityRole="button"
          accessibilityLabel={`call ${contact.displayName} instead of walkie`}
          disabled={busy}
          onPress={() => void startCallWith(contact)}
          style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        >
          <ContactAvatar displayName={contact.displayName} size={44} verified={contact.verified} />
          <View style={styles.rowText}>
            <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              {contact.displayName}
            </Text>
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              encrypted call instead
            </Text>
          </View>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
            call
          </Text>
        </Pressable>
      ))}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="open private rooms"
        onPress={() => router.push('/rooms')}
        style={[styles.alt, { borderColor: theme.colors.secondary }]}
      >
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.secondary }}>
          open private rooms ({stateOf('FEATURE_PRIVATE_ROOMS')})
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  rowText: { flex: 1, gap: 2 },
  alt: { borderWidth: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
});