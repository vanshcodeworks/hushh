import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import {
  HushButton,
  ContactAvatar,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  ConfirmationDialog,
  EncryptedBadge,
} from '~/components';
import { useSecurity } from '~/hooks/useSecurity';

/**
 * Security Center. A contact is only shown as verified after a real fingerprint
 * comparison — "connected" is never rendered as "verified".
 */
export default function SecurityScreen(): React.ReactElement {
  const theme = useTheme();
  const { me, devices, contacts, status, error, revokeDevice, deleteAccount } = useSecurity();
  const [revoking, setRevoking] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const phrase = revoking ? 'REVOKE' : 'DELETE_ACCOUNT';

  const verified = contacts.filter((c) => c.verified);
  const changed = contacts.filter((c) => c.fingerprintChanged);
  const activeDevices = devices.filter((d) => !d.revokedAt);

  const closeDialog = () => {
    setRevoking(null);
    setConfirmDelete(false);
    setTyped('');
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        security center
      </Text>

      {status === 'pending' ? (
        <LoadingSkeleton width="100%" height={120} />
      ) : error ? (
        <ErrorState message="we could not load your security data." onRetry={() => undefined} />
      ) : (
        <>
          <View style={styles.block}>
            <EncryptedBadge verified />
            <Text style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              {me?.displayName ?? 'account'} · @{me?.username ?? 'unknown'}
            </Text>
            <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              identity fingerprint{' '}
              {me?.identityFingerprint ? me.identityFingerprint.replace(/(.{8})/g, '$1 ').trim() : 'unavailable'}
            </Text>
          </View>

          <Text style={{ ...theme.typography.heading, color: theme.colors.textPrimary, marginTop: 12 }}>
            devices ({activeDevices.length})
          </Text>
          {activeDevices.length === 0 ? (
            <EmptyState title="no devices" message="This device is the only one signed in." />
          ) : (
            activeDevices.map((device) => (
              <View key={device.id} style={styles.row}>
                <View style={styles.rowText}>
                  <Text style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>{device.name}</Text>
                  <Text numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                    {device.fingerprint.slice(0, 8)}…{device.verified ? ' · verified' : ''}
                  </Text>
                </View>
                <HushButton
                  label="revoke"
                  size="sm"
                  variant="ghost"
                  haptic={false}
                  onPress={() => {
                    setTyped('');
                    setRevoking(device.id);
                  }}
                  testID={`revoke-${device.id}`}
                />
              </View>
            ))
          )}

          <Text style={{ ...theme.typography.heading, color: theme.colors.textPrimary, marginTop: 12 }}>
            verified contacts ({verified.length})
          </Text>
          {verified.map((contact) => (
            <View key={contact.id} style={styles.row}>
              <ContactAvatar displayName={contact.displayName} avatarUrl={contact.avatarUrl} verified />
              <Text style={[styles.rowText, { ...theme.typography.body, color: theme.colors.textPrimary }]}>
                {contact.displayName}
              </Text>
              <HushButton
                label="verify again"
                size="sm"
                variant="ghost"
                haptic={false}
                onPress={() => router.push(`/contacts/${contact.userId}`)}
              />
            </View>
          ))}

          {changed.length > 0 ? (
            <>
              <Text style={{ ...theme.typography.heading, color: theme.colors.danger, marginTop: 12 }}>
                identity changed ({changed.length})
              </Text>
              {changed.map((contact) => (
                <View key={contact.id} style={styles.row}>
                  <ContactAvatar displayName={contact.displayName} avatarUrl={contact.avatarUrl} />
                  <View style={styles.rowText}>
                    <Text style={{ ...theme.typography.body, color: theme.colors.textPrimary }}>
                      {contact.displayName}
                    </Text>
                    <Text style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                      their key changed — do not trust until re-verified
                    </Text>
                  </View>
                  <HushButton
                    label="reverify"
                    size="sm"
                    variant="secondary"
                    onPress={() => router.push(`/contacts/${contact.userId}`)}
                  />
                </View>
              ))}
            </>
          ) : null}

          <HushButton
            label="what the server can see"
            onPress={() => router.push('/security/privacy-model')}
            variant="ghost"
          />
        </>
      )}

      <HushButton label="delete account" variant="danger" onPress={() => setConfirmDelete(true)} />

      <TextInput
        accessibilityLabel={`type ${phrase} to confirm`}
        placeholder={`type ${phrase} to confirm`}
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="characters"
        value={typed}
        onChangeText={setTyped}
        style={[
          styles.input,
          { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
        ]}
      />

      <ConfirmationDialog
        visible={revoking !== null || confirmDelete}
        title={revoking ? 'revoke this device?' : 'delete your account?'}
        message={
          revoking
            ? 'The device loses access immediately. Future messages stay unreadable for it.'
            : 'This deletes your account and revokes every session. It cannot be undone.'
        }
        confirmLabel={revoking ? 'revoke' : 'delete account'}
        destructive
        confirmationPhrase={phrase}
        confirmDisabled={typed !== phrase}
        onCancel={closeDialog}
        onConfirm={() => {
          if (revoking) void revokeDevice(revoking);
          else void deleteAccount();
          closeDialog();
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10, paddingBottom: 40 },
  block: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  rowText: { flex: 1 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, minHeight: 48 },
});