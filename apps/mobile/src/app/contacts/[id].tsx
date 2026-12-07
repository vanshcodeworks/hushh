import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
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
import { useContactDetail } from '~/hooks/useContactDetail';

export default function ContactDetailScreen(): React.ReactElement {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string }>();
  const contactId = params.id ?? '';
  const { contact, status, error, verify, block, sendRequest } = useContactDetail(contactId);
  const [typed, setTyped] = useState('');
  const [blocking, setBlocking] = useState(false);

  if (status === 'pending') {
    return (
      <View style={[styles.center, { backgroundColor: theme.colors.background }]}>
        <LoadingSkeleton width="80%" height={120} />
      </View>
    );
  }

  if (error || !contact) {
    return (
      <View style={[styles.center, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          title="not your contact yet"
          message="Scan their QR code or search their username, then compare fingerprints before you trust the connection."
          actionLabel="scan a QR code"
          onAction={() => router.push('/scan')}
        />
        <HushButton
          label="send a contact request"
          onPress={() => void sendRequest()}
          variant="secondary"
        />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <View style={styles.header}>
        <ContactAvatar
          displayName={contact.displayName}
          avatarUrl={contact.avatarUrl}
          size={72}
          verified={contact.verified}
        />
        <View style={styles.headerText}>
          <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
            {contact.displayName}
          </Text>
          <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            @{contact.username}
          </Text>
        </View>
        <EncryptedBadge verified={contact.verified} />
      </View>

      {contact.fingerprintChanged ? (
        <Text style={{ ...theme.typography.body, color: theme.colors.danger }}>
          This contact's identity changed. Verify their fingerprint again before sending voice messages.
        </Text>
      ) : null}

      {contact.status ? (
        <Text style={{ ...theme.typography.body, color: theme.colors.textPrimary }}>{contact.status}</Text>
      ) : null}

      <View style={styles.actions}>
        <HushButton
          label="open conversation"
          onPress={() => router.push(`/conversation/${contactId}`)}
          testID={`contact-open-${contactId}`}
        />
        <HushButton label="verify identity" onPress={() => void verify()} variant="secondary" />
        <HushButton label="call" onPress={() => router.push(`/call/${contactId}`)} variant="ghost" />
        <HushButton label="block" onPress={() => setBlocking(true)} variant="ghost" />
      </View>

      {contact.localNotes ? (
        <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {contact.localNotes}
        </Text>
      ) : null}

      <ConfirmationDialog
        visible={blocking}
        title="block this contact?"
        message="They will not be able to call you or send you messages. You can unblock at any time."
        confirmLabel="block"
        destructive
        confirmDisabled={typed !== 'BLOCK'}
        onCancel={() => {
          setBlocking(false);
          setTyped('');
        }}
        onConfirm={() => {
          void block(true);
          setBlocking(false);
          setTyped('');
        }}
      />

      <TextInput
        accessibilityLabel="type BLOCK to confirm"
        placeholder="type BLOCK to confirm"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="characters"
        value={typed}
        onChangeText={setTyped}
        style={[
          styles.input,
          { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
        ]}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  container: { padding: 20, gap: 10, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerText: { flex: 1, gap: 2 },
  actions: { gap: 8, marginTop: 8 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, minHeight: 48 },
});