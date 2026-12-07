/**
 * Contact card: the real Trust Check state, the safety number, a real encrypted
 * call, favourites, local notes, block and delete.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { isEnabled, stateOf } from '@hushh/config';
import { ContactAvatar, EmptyState, ErrorState, EncryptedBadge } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, routeParam, useResource } from '../_layout';
import { getMe } from '~/services/auth';
import { deleteContact, listContacts, setBlocked, updateContact, verifyContact } from '~/services/contacts';
import { safetyNumber } from '~/services/devices';
import { startCall } from '~/services/calls';
import { errorMessage } from '~/services/api-client';
import { unavailableMessage } from '../_layout';
import type { Contact } from '@hushh/contracts';

export default function ContactRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams();
  const contactId = routeParam(params.id);

  const contacts = useResource(['contacts'], listContacts);
  const me = useResource(['me'], getMe);

  const contact: Contact | undefined = useMemo(
    () => contacts.data?.find((candidate) => candidate.id === contactId || candidate.userId === contactId),
    [contacts.data, contactId],
  );

  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [safety, setSafety] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const run = async (): Promise<void> => {
      if (!contact?.fingerprint || !me.data?.identityFingerprint) return;
      try {
        const value = await safetyNumber(me.data.identityFingerprint, contact.fingerprint);
        if (alive) setSafety(value);
      } catch (cause) {
        if (alive) setNotice(errorMessage(cause));
      }
    };
    void run();
    return () => {
      alive = false;
    };
  }, [contact?.fingerprint, me.data?.identityFingerprint]);

  useEffect(() => {
    setNotes(contact?.localNotes ?? '');
  }, [contact?.localNotes]);

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      contacts.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  if (contacts.loading || me.loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <LoadingBlock rows={3} />
      </View>
    );
  }

  if (contacts.offline || me.offline) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <ErrorState offline message="You are offline. This contact cannot be loaded or changed." onRetry={() => {
          contacts.reload();
          me.reload();
        }} />
      </View>
    );
  }

  if (!contact) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          title="contact not found"
          message="This contact is not in your circle on this device."
          actionLabel="open circle"
          onAction={() => router.push('/(main)/circle')}
        />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="back" onPress={() => router.back()} style={styles.back}>
        <View style={[styles.backChevron, { borderColor: theme.colors.textSecondary }]} />
      </Pressable>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.identity}>
          <ContactAvatar
            displayName={contact.displayName}
            avatarUrl={contact.avatarUrl}
            size={80}
            verified={contact.verified}
            availability={contact.availability === 'available' ? 'available' : 'offline'}
          />
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
          >
            {contact.displayName}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            @{contact.username} · availability {contact.availability}
            {contact.lastContactAt ? ` · last contact ${new Date(contact.lastContactAt).toLocaleString()}` : ''}
          </Text>
          <EncryptedBadge verified={contact.verified} size="md" />
        </View>

        <NoticeBanner
          text={
            notice ??
            (contact.fingerprintChanged
              ? 'Identity changed. This contact’s key fingerprint is different from the one you verified — compare the safety number before sending anything.'
              : contact.verified
                ? ''
                : 'This identity is encrypted but not yet verified. Compare the safety number or scan their QR code.')
          }
          tone={notice || contact.fingerprintChanged ? 'warn' : 'info'}
        />

        <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            safety number
          </Text>
          <Text allowFontScaling selectable style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            {safety ?? 'unavailable — both fingerprints are needed'}
          </Text>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            their fingerprint: {contact.fingerprint ?? 'unknown'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            yours: {me.data?.identityFingerprint ?? 'unknown'}
          </Text>
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`call ${contact.displayName}`}
            disabled={busy || contact.isBlocked}
            onPress={() =>
              void run(async () => {
                if (!isEnabled('FEATURE_CALLS')) {
                  setNotice(unavailableMessage('FEATURE_CALLS', 'Calls'));
                  return;
                }
                const call = await startCall({ calleeId: contact.userId });
                router.push(`/call/${call.id}`);
              })
            }
            style={[styles.primary, { backgroundColor: theme.colors.accent }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.background }}>
              call
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`send a voice drop to ${contact.displayName}`}
            disabled={busy || contact.isBlocked}
            onPress={() => router.push(`/conversation/${contact.id}?record=1`)}
            style={[styles.secondary, { borderColor: theme.colors.border }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              drop
            </Text>
          </Pressable>
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`verify ${contact.displayName} by scanning their QR code`}
            disabled={busy}
            onPress={() => router.push(`/scan/index?contact=${encodeURIComponent(contact.id)}`)}
            style={[styles.secondary, { borderColor: theme.colors.secondary }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.secondary }}>
              verify with QR
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`mark ${contact.displayName} verified using the fingerprint shown above`}
            disabled={busy || !contact.fingerprint}
            onPress={() => void run(() => verifyContact(contact.id, { fingerprint: contact.fingerprint ?? '' }))}
            style={[styles.secondary, { borderColor: theme.colors.border }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              mark verified
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={contact.isFavourite ? 'remove from favourites' : 'add to favourites'}
            disabled={busy}
            onPress={() => void run(() => updateContact(contact.id, { isFavourite: !contact.isFavourite }))}
            style={[styles.secondary, { borderColor: theme.colors.border }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              {contact.isFavourite ? 'unpin' : 'pin'}
            </Text>
          </Pressable>
        </View>

        <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            local note (never leaves this device)
          </Text>
          <TextInput
            accessibilityLabel="local note"
            placeholder="note to self"
            placeholderTextColor={theme.colors.textSecondary}
            multiline
            value={notes}
            onChangeText={setNotes}
            style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="save local note"
            disabled={busy}
            onPress={() => void run(() => updateContact(contact.id, { localNotes: notes }))}
            style={[styles.secondary, { borderColor: theme.colors.accent }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
              save note
            </Text>
          </Pressable>
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={contact.isBlocked ? `unblock ${contact.displayName}` : `block ${contact.displayName}`}
            disabled={busy}
            onPress={() => void run(() => setBlocked(contact.id, !contact.isBlocked))}
            style={[styles.danger, { borderColor: theme.colors.danger }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.danger }}>
              {contact.isBlocked ? 'unblock' : 'block'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`delete ${contact.displayName} from your circle`}
            disabled={busy}
            onPress={() => void run(() => deleteContact(contact.id)).then(() => router.back())}
            style={[styles.danger, { borderColor: theme.colors.danger }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.danger }}>
              remove contact
            </Text>
          </Pressable>
        </View>

        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          calls rollout: {stateOf('FEATURE_CALLS')} · drops rollout: {stateOf('FEATURE_VOICE_DROPS')}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  back: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, alignSelf: 'flex-start' },
  backChevron: { width: 10, height: 10, borderLeftWidth: 2, borderBottomWidth: 2, transform: [{ rotate: '45deg' }] },
  body: { padding: 20, gap: 14 },
  identity: { alignItems: 'center', gap: 6 },
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 8 },
  actions: { flexDirection: 'row', gap: 10 },
  primary: { flex: 1, borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  secondary: { flex: 1, borderWidth: 1, borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  danger: { flex: 1, borderWidth: 1, borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 16, padding: 12, minHeight: 72, textAlignVertical: 'top' },
});