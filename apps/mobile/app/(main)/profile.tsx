/**
 * Profile: your own identity card, the real Trust Check codes, the registered
 * device list, and the doors into Security Centre, Settings, Notifications and
 * the QR routes.
 *
 * Visual system: "Tactile Bento" — see
 * docs/design/stitch/q._profile_security_center/code.html and
 * docs/design/stitch/hushh_design_system.md.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, useThemeControls, type Theme } from '~/theme';
import { useResource } from '../_layout';
import { getMe, logout } from '~/services/auth';
import { listContacts } from '~/services/contacts';
import { listDevices, safetyNumber } from '~/services/devices';
import type { Contact, Device } from '@hushh/contracts';

/* ------------------------------------------------------------------ *
 * Tactile Bento primitives
 * ------------------------------------------------------------------ */

type Tone = 'neutral' | 'primary' | 'secondary' | 'danger' | 'success' | 'elevated';

function toneOf(theme: Theme, tone: Tone): { background: string; foreground: string; border: string } {
  switch (tone) {
    case 'primary':
      return { background: theme.colors.primary, foreground: theme.colors.onPrimary, border: theme.colors.primary };
    case 'secondary':
      return { background: theme.colors.secondary, foreground: theme.colors.onSecondary, border: theme.colors.secondary };
    case 'danger':
      return { background: theme.colors.error, foreground: theme.colors.onError, border: theme.colors.error };
    case 'success':
      return { background: theme.colors.success, foreground: theme.colors.onSuccess, border: theme.colors.success };
    case 'elevated':
      return {
        background: theme.colors.surfaceElevated,
        foreground: theme.colors.onSurfaceElevated,
        border: theme.colors.outlineVariant,
      };
    default:
      return {
        background: theme.colors.surface,
        foreground: theme.colors.onSurface,
        border: theme.colors.outlineVariant,
      };
  }
}

function Tappable({
  onPress,
  disabled = false,
  label,
  hint,
  role = 'button',
  selected,
  checked,
  style,
  children,
  haptic = 'light',
}: {
  onPress: () => void;
  disabled?: boolean;
  label: string;
  hint?: string;
  role?: 'button' | 'checkbox' | 'radio' | 'tab' | 'switch';
  selected?: boolean;
  checked?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  haptic?: 'light' | 'selection' | 'none';
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, selected, checked }}
      disabled={disabled}
      onPress={() => {
        if (haptic !== 'none') fireHaptic(haptic);
        onPress();
      }}
      style={({ pressed }) => [
        style,
        pressed && !disabled ? { opacity: 0.9, transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

function Pill({
  label,
  tone = 'neutral',
  onPress,
  disabled = false,
  accessibilityLabel,
  leading,
  minHeight = 36,
}: {
  label: string;
  tone?: Tone;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  leading?: IconName;
  minHeight?: number;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, tone);
  const body = (
    <>
      {leading ? <Icon name={leading} color={colors.foreground} size={16} /> : null}
      <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-sm'], color: colors.foreground }}>
        {label}
      </Text>
    </>
  );
  const style: StyleProp<ViewStyle> = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    minHeight,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  };
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Tappable
      label={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      style={[style, disabled ? { opacity: 0.45 } : null]}
    >
      {body}
    </Tappable>
  );
}

/** Bento row: hairline surface card, leading icon, title + hint, trailing slot. */
function BentoRow({
  icon,
  iconTone = 'secondary',
  title,
  hint,
  value,
  onPress,
  disabled = false,
  trailing = 'chevron',
}: {
  icon: IconName;
  iconTone?: Tone;
  title: string;
  hint?: string;
  value?: string;
  onPress?: () => void;
  disabled?: boolean;
  trailing?: 'chevron' | 'none';
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, iconTone);
  const content = (
    <>
      <View style={styles.rowIdentity}>
        <Icon name={icon} color={colors.foreground} size={22} />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
            {title}
          </Text>
          {hint ? (
            <Text allowFontScaling numberOfLines={2} style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              {hint}
            </Text>
          ) : null}
        </View>
      </View>
      {value ? (
        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {value}
        </Text>
      ) : null}
      {trailing === 'chevron' ? <Icon name="chevron-right" color={theme.colors.onSurfaceVariant} size={20} /> : null}
    </>
  );
  const style: StyleProp<ViewStyle> = [
    {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: theme.spacing.md,
      borderWidth: 1,
      borderColor: theme.colors.outlineVariant,
      backgroundColor: theme.colors.surface,
      borderRadius: theme.radius.xl,
      padding: theme.spacing.lg,
      minHeight: 64,
    },
  ];
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Tappable
      label={title}
      hint={hint}
      disabled={disabled}
      onPress={onPress}
      style={[style, disabled ? { opacity: 0.5 } : null]}
    >
      {content}
    </Tappable>
  );
}

function Avatar({
  displayName,
  avatarUrl,
  size = 56,
  verified = false,
}: {
  displayName: string;
  avatarUrl?: string | null;
  size?: number;
  verified?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const initial = (displayName.trim()[0] ?? '?').toUpperCase();
  const radius = size / 2;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${displayName}${verified ? ', verified identity' : ''}`}
      style={{ width: size, height: size }}
    >
      {avatarUrl ? (
        <Image
          source={{ uri: avatarUrl }}
          style={{ width: size, height: size, borderRadius: radius, borderWidth: 2, borderColor: theme.colors.primary }}
        />
      ) : (
        <View
          style={{
            width: size,
            height: size,
            borderRadius: radius,
            borderWidth: 2,
            borderColor: theme.colors.primary,
            backgroundColor: theme.colors.surfaceElevated,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text allowFontScaling style={{ ...theme.typography['headline-md'], color: theme.colors.onSurfaceElevated }}>
            {initial}
          </Text>
        </View>
      )}
    </View>
  );
}

function Skeleton({ height = 72 }: { height?: number }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel="loading"
      style={{
        height,
        borderRadius: theme.radius.xl,
        borderWidth: 1,
        borderColor: theme.colors.outlineVariant,
        backgroundColor: theme.colors.surfaceElevated,
      }}
    />
  );
}

function StateCard({
  title,
  message,
  tone = 'neutral',
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  tone?: 'neutral' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const border = tone === 'error' ? theme.colors.error : theme.colors.outline;
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      style={{
        borderWidth: 1,
        borderColor: border,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius['2xl'],
        padding: theme.spacing.xl,
        gap: theme.spacing.sm,
        alignItems: 'center',
      }}
    >
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography['title-md'], color: theme.colors.onSurface, textAlign: 'center' }}
      >
        {title}
      </Text>
      <Text
        allowFontScaling
        style={{
          ...theme.typography['body-md'],
          color: theme.colors.onSurfaceVariant,
          textAlign: 'center',
          maxWidth: 320,
        }}
      >
        {message}
      </Text>
      {actionLabel && onAction ? <Pill label={actionLabel} tone="primary" onPress={onAction} minHeight={44} /> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

/** The device this build runs on, as the server last saw it. */
function deviceName(device: Device | undefined): string {
  return device?.name ?? 'this device';
}

export default function ProfileRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const controls = useThemeControls();
  const router = useRouter();
  const me = useResource(['me'], getMe);
  const devices = useResource(['devices'], listDevices);
  const contacts = useResource(['contacts'], listContacts);

  const [codes, setCodes] = useState<Record<string, string>>({});

  const user = me.data;
  const deviceList = useMemo(() => devices.data ?? [], [devices.data]);
  const contactList = useMemo(() => contacts.data ?? [], [contacts.data]);
  const verified = useMemo(
    () => contactList.filter((contact) => contact.verified && !contact.fingerprintChanged),
    [contactList],
  );

  /**
   * Trust Check codes are derived, not stored: SHA-256 over the two sorted
   * fingerprints. If the adapter is missing the card says so instead of
   * inventing digits.
   */
  useEffect(() => {
    let alive = true;
    const run = async (): Promise<void> => {
      if (!user?.identityFingerprint) return;
      const targets = verified.filter((contact) => contact.fingerprint);
      const next: Record<string, string> = {};
      for (const contact of targets) {
        try {
          next[contact.id] = await safetyNumber(user.identityFingerprint, contact.fingerprint ?? '');
        } catch {
          // A missing adapter leaves the card without a code; never a fake one.
        }
      }
      if (alive) setCodes(next);
    };
    void run();
    return () => {
      alive = false;
    };
  }, [user?.identityFingerprint, verified]);

  const rows: readonly { icon: IconName; title: string; hint: string; onPress: () => void }[] = [
    {
      icon: 'shield-check',
      title: 'Security Centre',
      hint: 'devices, sessions, verified identities, blocked list',
      onPress: () => router.push('/security'),
    },
    {
      icon: 'settings',
      title: 'Settings',
      hint: 'appearance, notifications, audio, privacy, storage',
      onPress: () => router.push('/settings'),
    },
    {
      icon: 'bell',
      title: 'Notifications',
      hint: 'what arrived and when',
      onPress: () => router.push('/notifications'),
    },
    {
      icon: 'qr',
      title: 'My invite QR',
      hint: 'let someone add you with Trust Check',
      onPress: () => router.push('/qr'),
    },
    {
      icon: 'qr',
      title: 'Scan a QR code',
      hint: 'verify a contact identity in person',
      onPress: () => router.push('/scan'),
    },
  ];

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        {/* ---- Identity card ---- */}
        {me.loading ? (
          <Skeleton height={132} />
        ) : me.offline ? (
          <StateCard
            tone="error"
            title="offline"
            message="You are offline. Your profile cannot be loaded from the server right now."
            actionLabel="retry"
            onAction={me.reload}
          />
        ) : me.error ? (
          <StateCard tone="error" title="profile unavailable" message={me.error} actionLabel="retry" onAction={me.reload} />
        ) : user ? (
          <View style={[styles.identityCard, { paddingTop: theme.spacing.sm }]}>
            <View style={styles.identityHeader}>
              <Avatar displayName={user.displayName} avatarUrl={user.avatarUrl} size={56} />
              <View style={styles.identityText}>
                <Text
                  allowFontScaling
                  accessibilityRole="header"
                  style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
                >
                  {user.displayName}
                </Text>
                <Text
                  allowFontScaling
                  numberOfLines={1}
                  style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                >
                  @{user.username} · {deviceName(deviceList[0])}
                </Text>
              </View>
              <Pill
                label={user.identityFingerprint ? 'Protected' : 'Unverified'}
                tone={user.identityFingerprint ? 'success' : 'neutral'}
                leading="shield-check"
                accessibilityLabel={
                  user.identityFingerprint ? 'identity protected' : 'identity fingerprint missing'
                }
              />
            </View>
            <View style={styles.identityMeta}>
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                email {user.email ? (user.emailVerified ? 'verified' : 'unverified') : 'not set'} · availability{' '}
                {user.availability}
              </Text>
              <Text
                allowFontScaling
                selectable
                style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
              >
                {user.identityFingerprint ?? 'no identity fingerprint on this account'}
              </Text>
            </View>
            <View style={styles.identityActions}>
              <Pill
                label="Show as QR"
                tone="primary"
                accessibilityLabel="show your identity as a QR code for Trust Check"
                onPress={() => router.push('/qr')}
                minHeight={44}
              />
              <Pill
                label="Scan"
                accessibilityLabel="scan someone else's QR code"
                onPress={() => router.push('/scan')}
                minHeight={44}
              />
            </View>
          </View>
        ) : (
          <StateCard
            title="no identity yet"
            message="Complete onboarding to create the identity this profile describes."
            actionLabel="open home"
            onAction={() => router.push('/(main)/home')}
          />
        )}

        {/* ---- Trust Check card ---- */}
        <View
          style={[
            styles.trustCard,
            {
              borderColor: theme.colors.outlineVariant,
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius['2xl'],
              padding: theme.spacing.xl,
              gap: theme.spacing.md,
            },
          ]}
        >
          <View style={styles.trustHeader}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-md'], color: theme.colors.onSurface }}
            >
              Trust Check
            </Text>
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.success }}>
              {verified.length} verified
            </Text>
          </View>
          <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
            Compare your voice code with a friend in person or on a call to confirm nobody is listening in. The code
            below is derived from both identity fingerprints, so it never leaves this device.
          </Text>
          {contacts.loading ? (
            <Skeleton height={64} />
          ) : contacts.offline ? (
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              You are offline, so the verified list cannot be read right now.
            </Text>
          ) : contacts.error ? (
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.error }}>
              {contacts.error}
            </Text>
          ) : verified.length === 0 ? (
            <View style={styles.trustEmpty}>
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                No identity has been compared yet.
              </Text>
              <Pill
                label="Scan a QR code"
                accessibilityLabel="scan a QR code to verify an identity"
                onPress={() => router.push('/scan')}
              />
            </View>
          ) : (
            verified.slice(0, 4).map((contact: Contact) => (
              <View
                key={contact.id}
                style={[
                  styles.trustRow,
                  {
                    backgroundColor: theme.colors.surfaceElevated,
                    borderRadius: theme.radius.xl,
                    padding: theme.spacing.md,
                    gap: theme.spacing.md,
                  },
                ]}
              >
                <View style={styles.trustIdentity}>
                  <Avatar displayName={contact.displayName} avatarUrl={contact.avatarUrl} size={40} verified />
                  <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                    <Text
                      allowFontScaling
                      numberOfLines={1}
                      style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
                    >
                      {contact.displayName}
                    </Text>
                    <Text
                      allowFontScaling
                      selectable
                      style={{ ...theme.typography['mono-md'], color: theme.colors.primary }}
                    >
                      {codes[contact.id] ?? 'code unavailable — the crypto adapter is not exposed in this build'}
                    </Text>
                  </View>
                </View>
                <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.success }}>
                  Verified
                </Text>
              </View>
            ))
          )}
          {verified.length > 4 && !contacts.loading ? (
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
              +{verified.length - 4} more verified
            </Text>
          ) : null}
        </View>

        {/* ---- Devices ---- */}
        <View style={styles.section}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
          >
            Devices
          </Text>
          {devices.loading ? (
            <Skeleton height={64} />
          ) : devices.offline ? (
            <StateCard
              tone="error"
              title="offline"
              message="You are offline. Registered devices cannot be listed right now."
              actionLabel="retry"
              onAction={devices.reload}
            />
          ) : devices.error ? (
            <StateCard tone="error" title="devices unavailable" message={devices.error} actionLabel="retry" onAction={devices.reload} />
          ) : deviceList.length === 0 ? (
            <StateCard
              title="no devices registered"
              message="Register this device from the Security Centre to receive calls and notifications."
              actionLabel="open security centre"
              onAction={() => router.push('/security')}
            />
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {deviceList.map((device) => (
                <BentoRow
                  key={device.id}
                  icon={device.revokedAt ? 'lock' : 'widget'}
                  iconTone={device.revokedAt ? 'neutral' : device.verified ? 'primary' : 'secondary'}
                  title={device.name}
                  hint={`${device.platform} · ${device.fingerprint}`}
                  value={device.revokedAt ? 'revoked' : device.verified ? 'verified' : 'unverified'}
                  trailing="none"
                  onPress={() => router.push('/security')}
                />
              ))}
            </View>
          )}
        </View>

        {/* ---- Doors ---- */}
        <View style={styles.section}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
          >
            Security & Preferences
          </Text>
          {rows.map((row) => (
            <BentoRow key={row.title} icon={row.icon} title={row.title} hint={row.hint} onPress={row.onPress} />
          ))}
        </View>

        {/* ---- Appearance + sign out ---- */}
        <View style={styles.section}>
          <BentoRow
            icon={theme.name === 'dark' ? 'moon' : 'sun'}
            title="Appearance"
            hint={`${controls.colorScheme} · prefers ${controls.preference}`}
            value="switch"
            onPress={controls.toggleScheme}
          />
          <BentoRow
            icon="alert"
            iconTone="danger"
            title="Sign out"
            hint="clears the local session on this device"
            trailing="none"
            onPress={() => {
              void (async () => {
                try {
                  await logout();
                } catch {
                  // Tokens are cleared locally by logout() even when the server is unreachable.
                }
                router.replace('/(onboarding)/welcome');
              })();
            }}
          />
        </View>

        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {deviceList.length} device{deviceList.length === 1 ? '' : 's'} registered · {verified.length} verified identit
          {verified.length === 1 ? 'y' : 'ies'}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 20, flexGrow: 1 },
  identityCard: { gap: 12, paddingTop: 8 },
  identityHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  identityText: { flex: 1, gap: 4, minWidth: 0 },
  identityMeta: { gap: 6 },
  identityActions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  trustCard: { gap: 12 },
  trustHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  trustEmpty: { gap: 8, alignItems: 'flex-start' },
  trustIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  trustRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  section: { gap: 8 },
  rowIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
});