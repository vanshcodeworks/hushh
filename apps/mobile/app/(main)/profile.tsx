/**
 * Profile: your own identity, device count and the doors into Security Center,
 * Settings, Notifications and the Trust Check QR routes.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ContactAvatar, EmptyState, ErrorState, EncryptedBadge } from '~/components';
import { useTheme } from '~/theme';
import { AsyncBody, LoadingBlock, NoticeBanner, routeParam } from '../_layout';
import { getMe, logout } from '~/services/auth';
import { useThemeControls } from '~/theme';
import { listDevices } from '~/services/devices';
import { useResource } from '../_layout';
import { isOnline } from '~/services/api-client';

export default function ProfileRoute(): React.ReactElement {
  const theme = useTheme();
  const controls = useThemeControls();
  const router = useRouter();
  const me = useResource(['me'], getMe);
  const devices = useResource(['devices'], listDevices);

  void routeParam;

  const rows: readonly { label: string; hint: string; onPress: () => void }[] = [
    { label: 'security centre', hint: 'devices, sessions, verified identities, blocked list', onPress: () => router.push('/security/index') },
    { label: 'settings', hint: 'appearance, notifications, audio, privacy, storage', onPress: () => router.push('/settings/index') },
    { label: 'notifications', hint: 'what arrived and when', onPress: () => router.push('/notifications') },
    { label: 'my invite QR', hint: 'let someone add you with Trust Check', onPress: () => router.push('/qr/index') },
    { label: 'scan a QR code', hint: 'verify a contact identity in person', onPress: () => router.push('/scan/index') },
  ];

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <AsyncBody resource={me}>
        {(user) => (
          <View style={styles.header}>
            <ContactAvatar displayName={user.displayName} avatarUrl={user.avatarUrl} size={64} availability={user.availability} />
            <View style={styles.headerText}>
              <Text
                allowFontScaling
                accessibilityRole="header"
                style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
              >
                {user.displayName}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                @{user.username} · availability {user.availability}
              </Text>
              <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                email {user.email ? (user.emailVerified ? 'verified' : 'unverified') : 'not set'}
              </Text>
              <EncryptedBadge verified size="md" />
            </View>
          </View>
        )}
      </AsyncBody>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="identity fingerprint, used for trust check"
        style={[styles.fingerprint, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        onPress={() => router.push('/qr/index')}
      >
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          identity fingerprint
        </Text>
        <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {me.data?.identityFingerprint ?? 'unavailable'}
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
          show as QR for Trust Check
        </Text>
      </Pressable>

      <View style={styles.rows}>
        {rows.map((row) => (
          <Pressable
            key={row.label}
            accessibilityRole="button"
            accessibilityLabel={row.label}
            onPress={row.onPress}
            style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
          >
            <View style={styles.rowText}>
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                {row.label}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {row.hint}
              </Text>
            </View>
            <View style={[styles.chevron, { borderColor: theme.colors.textSecondary }]} />
          </Pressable>
        ))}
      </View>

      <AsyncBody resource={devices}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title="no devices registered"
              message="Register this device from the Security Centre to receive calls and notifications."
              actionLabel="open security centre"
              onAction={() => router.push('/security/index')}
            />
          ) : (
            <View style={styles.devices}>
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                {list.length} device{list.length === 1 ? '' : 's'} registered
              </Text>
              {list.map((device) => (
                <Text key={device.id} allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {device.name} · {device.revokedAt ? 'revoked' : 'active'} · {device.verified ? 'verified' : 'unverified'}
                </Text>
              ))}
            </View>
          )
        }
      </AsyncBody>

      <NoticeBanner text={me.error ?? devices.error ?? ''} />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="toggle dark or light appearance"
        onPress={controls.toggleScheme}
        style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
      >
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          appearance: {controls.colorScheme}
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.secondary }}>
          tap to switch
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="sign out of this device"
        disabled={!me.data}
        onPress={() => {
          void (async () => {
            if (!(await isOnline())) return;
            await logout();
            router.replace('/(onboarding)/welcome');
          })();
        }}
        style={[styles.signOut, { borderColor: theme.colors.danger }]}
      >
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.danger }}>
          sign out
        </Text>
      </Pressable>

      {me.loading || devices.loading ? <LoadingBlock rows={2} /> : null}
      {me.offline || devices.offline ? (
        <ErrorState offline message="You are offline. Your profile is loaded from cache." onRetry={() => {
          me.reload();
          devices.reload();
        }} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 14 },
  header: { flexDirection: 'row', gap: 14, alignItems: 'center', paddingTop: 8 },
  headerText: { flex: 1, gap: 4 },
  fingerprint: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 4 },
  rows: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 20, padding: 14 },
  rowText: { flex: 1, gap: 2 },
  chevron: { width: 10, height: 10, borderTopWidth: 2, borderRightWidth: 2, transform: [{ rotate: '45deg' }] },
  devices: { gap: 4 },
  signOut: { borderWidth: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});