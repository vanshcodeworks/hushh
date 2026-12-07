/**
 * Security Centre: devices with revocation, verified / unverified contacts,
 * fingerprint-change warnings, the live realtime session, privacy settings, the
 * blocked list and account deletion. Every destructive action requires the
 * documented phrase to be typed before the ConfirmationDialog can confirm.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import type { PrivacySettings } from '@hushh/contracts';
import {
  ConfirmationDialog,
  ContactAvatar,
  EmptyState,
  ErrorState,
  EncryptedBadge,
} from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useResource } from '../_layout';
import { getMe, updateMe } from '~/services/auth';
import { listContacts, setBlocked } from '~/services/contacts';
import { listDevices, revokeDevice } from '~/services/devices';
import { realtime, type RealtimeStatus } from '~/services/realtime';
import { errorMessage } from '~/services/api-client';
import { unavailableMessage } from '../_layout';
import type { Contact, Device } from '@hushh/contracts';

type ConfirmKind = 'revoke-device' | 'delete-account';
interface Confirm {
  kind: ConfirmKind;
  device?: Device;
}

const PHRASES: Record<ConfirmKind, string> = {
  'revoke-device': 'REVOKE',
  // The API contract accepts the literal DELETE; the UI asks for the stricter,
  // unambiguous phrase before it is ever sent.
  'delete-account': 'DELETE_ACCOUNT',
};

const LAST_SEEN: readonly PrivacySettings['lastSeen'][] = ['everyone', 'contacts', 'nobody'];

export default function SecurityRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();

  const devices = useResource(['devices'], listDevices);
  const contacts = useResource(['contacts'], listContacts);
  const me = useResource(['me'], getMe);

  const [status, setStatus] = useState<RealtimeStatus>(() => realtime.getStatus());
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [dialog, setDialog] = useState<Confirm | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => realtime.subscribeStatus(setStatus), []);

  const privacy: PrivacySettings | undefined = me.data?.privacy;
  const deviceList = useMemo(() => devices.data ?? [], [devices.data]);
  const contactList = useMemo(() => contacts.data ?? [], [contacts.data]);
  const verified = useMemo(() => contactList.filter((contact) => contact.verified && !contact.fingerprintChanged), [contactList]);
  const unverified = useMemo(() => contactList.filter((contact) => !contact.verified), [contactList]);
  const changed = useMemo(() => contactList.filter((contact) => contact.fingerprintChanged), [contactList]);
  const blocked = useMemo(() => contactList.filter((contact) => contact.isBlocked), [contactList]);

  const loading = devices.loading || contacts.loading || me.loading;
  const offline = devices.offline || contacts.offline || me.offline;
  const failure = devices.error ?? contacts.error ?? me.error;

  const setPrivacy = async (patch: Partial<PrivacySettings>): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      await updateMe({ privacy: patch });
      me.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const execute = async (): Promise<void> => {
    if (!dialog) return;
    setBusy(true);
    setNotice(null);
    try {
      if (dialog.kind === 'revoke-device' && dialog.device) {
        await revokeDevice(dialog.device.id);
        devices.reload();
      } else if (dialog.kind === 'delete-account') {
        const { deleteMe } = await import('~/services/auth');
        await deleteMe('DELETE');
        router.replace('/(onboarding)/welcome');
      }
      setDialog(null);
      setConfirm(null);
      setTyped('');
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async (contact: Contact): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      await setBlocked(contact.id, !contact.isBlocked);
      contacts.reload();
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
        security centre
      </Text>

      <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

      {loading ? <LoadingBlock rows={4} /> : null}
      {!loading && offline ? (
        <ErrorState offline message="You are offline. Security state cannot be loaded or changed right now." onRetry={() => {
          devices.reload();
          contacts.reload();
          me.reload();
        }} />
      ) : null}
      {!loading && !offline && failure ? <ErrorState message={failure} onRetry={devices.reload} /> : null}

      <ScrollView contentContainerStyle={styles.sections}>
        <Section title="this session">
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            realtime connection: {status}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            {status === 'connected'
              ? 'Events are delivered over the authenticated socket and acked one by one.'
              : 'The socket is not delivering events; actions still go over REST.'}
          </Text>
        </Section>

        <Section title={`devices (${deviceList.length})`}>
          {deviceList.length === 0 ? (
            <EmptyState
              title="no devices"
              message="Register this device so it can receive calls and notifications."
              actionLabel="reload"
              onAction={devices.reload}
            />
          ) : (
            deviceList.map((device) => (
              <View
                key={device.id}
                style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
              >
                <View style={styles.rowText}>
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                    {device.name} · {device.platform}
                  </Text>
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                    {device.revokedAt ? `revoked ${new Date(device.revokedAt).toLocaleString()}` : 'active'}
                    {device.lastSeenAt ? ` · seen ${new Date(device.lastSeenAt).toLocaleString()}` : ''}
                  </Text>
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                    {device.fingerprint}
                  </Text>
                </View>
                <EncryptedBadge verified={device.verified} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`revoke ${device.name}`}
                  disabled={Boolean(device.revokedAt) || busy}
                  onPress={() => {
                    setConfirm({ kind: 'revoke-device', device });
                    setTyped('');
                  }}
                  style={styles.danger}
                >
                  <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                    {device.revokedAt ? 'revoked' : 'revoke'}
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </Section>

        <Section title={`verified identities (${verified.length})`}>
          {verified.length === 0 ? (
            <EmptyState
              title="nothing verified"
              message="Compare a safety number in person, or scan their invite QR, to verify an identity."
              actionLabel="scan a QR code"
              onAction={() => router.push('/scan/index')}
            />
          ) : (
            verified.map((contact) => (
              <View key={contact.id} style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
                <ContactAvatar displayName={contact.displayName} size={36} verified />
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
                  {contact.displayName}
                </Text>
                <EncryptedBadge verified />
              </View>
            ))
          )}
        </Section>

        <Section title={`unverified identities (${unverified.length})`}>
          {unverified.map((contact) => (
            <Pressable
              key={contact.id}
              accessibilityRole="button"
              accessibilityLabel={`verify ${contact.displayName}`}
              onPress={() => router.push(`/contacts/${contact.id}`)}
              style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
            >
              <ContactAvatar displayName={contact.displayName} size={36} />
              <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
                {contact.displayName}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
                verify
              </Text>
            </Pressable>
          ))}
        </Section>

        <Section title={`fingerprint changes (${changed.length})`}>
          {changed.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
              No identity has changed since it was verified.
            </Text>
          ) : (
            changed.map((contact) => (
              <Pressable
                key={contact.id}
                accessibilityRole="button"
                accessibilityLabel={`${contact.displayName} identity changed, open to re-verify`}
                onPress={() => router.push(`/contacts/${contact.id}`)}
                style={[styles.row, { borderColor: theme.colors.danger, backgroundColor: theme.colors.surface }]}
              >
                <View style={styles.rowText}>
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                    {contact.displayName}
                  </Text>
                  <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                    identity changed — compare the safety number again before sending anything
                  </Text>
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                    {contact.fingerprint ?? 'no fingerprint'}
                  </Text>
                </View>
              </Pressable>
            ))
          )}
        </Section>

        <Section title="privacy settings">
          {!privacy ? (
            <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
              Privacy settings could not be read.
            </Text>
          ) : (
            <>
              <ToggleRow
                label="read receipts"
                value={privacy.readReceipts}
                onToggle={() => void setPrivacy({ readReceipts: !privacy.readReceipts })}
              />
              <ToggleRow
                label="play receipts"
                value={privacy.playReceipts}
                onToggle={() => void setPrivacy({ playReceipts: !privacy.playReceipts })}
              />
              <ToggleRow
                label="allow address book discovery"
                value={privacy.allowAddressBookDiscovery}
                onToggle={() => void setPrivacy({ allowAddressBookDiscovery: !privacy.allowAddressBookDiscovery })}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`who can see when you were last online: ${privacy.lastSeen}`}
                onPress={() =>
                  void setPrivacy({
                    lastSeen: LAST_SEEN[(LAST_SEEN.indexOf(privacy.lastSeen) + 1) % LAST_SEEN.length] ?? 'contacts',
                  })
                }
                style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
              >
                <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
                  last seen visible to
                </Text>
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
                  {privacy.lastSeen} · tap to change
                </Text>
              </Pressable>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                transcription: {stateOf('FEATURE_TRANSCRIPTION')} — {unavailableMessage('FEATURE_TRANSCRIPTION', 'Transcription')}
              </Text>
            </>
          )}
        </Section>

        <Section title={`blocked (${blocked.length})`}>
          {blocked.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
              Nobody is blocked.
            </Text>
          ) : (
            blocked.map((contact) => (
              <View key={contact.id} style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
                <ContactAvatar displayName={contact.displayName} size={36} />
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
                  {contact.displayName}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`unblock ${contact.displayName}`}
                  disabled={busy}
                  onPress={() => void toggleBlock(contact)}
                  style={styles.danger}
                >
                  <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                    unblock
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </Section>

        <Section title="account">
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            multi-device: {stateOf('FEATURE_MULTIDEVICE')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="delete your account"
            disabled={busy}
            onPress={() => {
              setConfirm({ kind: 'delete-account' });
              setTyped('');
            }}
            style={[styles.destroy, { borderColor: theme.colors.danger }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.danger }}>
              delete account
            </Text>
          </Pressable>
        </Section>
      </ScrollView>

      {/* Step 1 — the phrase. Step 2 is the ConfirmationDialog below. */}
      {confirm ? (
        <View style={[styles.phrasePanel, { borderColor: theme.colors.danger, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.label, color: theme.colors.danger }}>
            type {PHRASES[confirm.kind]} to continue
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            {confirm.kind === 'revoke-device'
              ? `Revoking ${confirm.device?.name ?? 'this device'} signs it out immediately and deletes its key material.`
              : 'Deleting your account removes your identity, devices, contacts and every Drop you sent or received.'}
          </Text>
          <TextInput
            accessibilityLabel={`confirmation phrase ${PHRASES[confirm.kind]}`}
            placeholder={PHRASES[confirm.kind]}
            placeholderTextColor={theme.colors.textSecondary}
            autoCapitalize="characters"
            autoCorrect={false}
            value={typed}
            onChangeText={setTyped}
            style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary }]}
          />
          <View style={styles.phraseActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="cancel"
              onPress={() => {
                setConfirm(null);
                setTyped('');
              }}
              style={[styles.phraseButton, { borderColor: theme.colors.border }]}
            >
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                cancel
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="continue to confirmation"
              disabled={typed.trim().toUpperCase() !== PHRASES[confirm.kind]}
              onPress={() => setDialog(confirm)}
              style={[
                styles.phraseButton,
                {
                  borderColor: theme.colors.danger,
                  opacity: typed.trim().toUpperCase() === PHRASES[confirm.kind] ? 1 : 0.4,
                },
              ]}
            >
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.danger }}>
                continue
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <ConfirmationDialog
        visible={dialog !== null}
        destructive
        title={dialog?.kind === 'delete-account' ? 'delete your account?' : 'revoke this device?'}
        message={
          dialog?.kind === 'delete-account'
            ? 'This cannot be undone. Every Drop, capsule, wave and contact relationship is removed.'
            : `The device is signed out immediately and its key material is deleted.`
        }
        confirmationPhrase={dialog ? PHRASES[dialog.kind] : undefined}
        confirmLabel={dialog?.kind === 'delete-account' ? 'delete account' : 'revoke device'}
        onConfirm={() => {
          void execute();
        }}
        onCancel={() => {
          setDialog(null);
        }}
      />
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function ToggleRow({
  label,
  value,
  onToggle,
}: {
  label: string;
  value: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      onPress={onToggle}
      style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
    >
      <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
        {label}
      </Text>
      <View
        style={[
          styles.switchTrack,
          { backgroundColor: value ? theme.colors.accent : theme.colors.elevated, borderColor: theme.colors.border },
        ]}
      >
        <View style={[styles.switchKnob, { backgroundColor: value ? theme.colors.background : theme.colors.textSecondary }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 10 },
  sections: { gap: 16, paddingBottom: 32 },
  section: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, padding: 12 },
  rowText: { flex: 1, gap: 2 },
  danger: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 10 },
  destroy: { borderWidth: 1, borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  switchTrack: { width: 52, height: 30, borderRadius: 999, borderWidth: 1, justifyContent: 'center', paddingHorizontal: 3 },
  switchKnob: { width: 22, height: 22, borderRadius: 999 },
  phrasePanel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 10 },
  phraseActions: { flexDirection: 'row', gap: 10 },
  phraseButton: { flex: 1, borderWidth: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 48 },
});