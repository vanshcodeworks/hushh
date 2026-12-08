/**
 * Security Centre: devices with revocation, verified / unverified contacts,
 * fingerprint-change warnings, the live realtime session, privacy settings, the
 * blocked list and account deletion. Every destructive action requires the
 * documented phrase to be typed before the confirmation dialog can confirm.
 *
 * Visual system: "Tactile Bento" — see
 * docs/design/stitch/q._profile_security_center/code.html.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import type { Contact, Device, PrivacySettings } from '@hushh/contracts';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, type Theme } from '~/theme';
import { useResource } from '../_layout';
import { getMe, updateMe } from '~/services/auth';
import { listContacts, setBlocked } from '~/services/contacts';
import { listDevices, revokeDevice, safetyNumber } from '~/services/devices';
import { realtime, type RealtimeStatus } from '~/services/realtime';
import { errorMessage } from '~/services/api-client';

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
  flex = false,
}: {
  label: string;
  tone?: Tone;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  leading?: IconName;
  minHeight?: number;
  flex?: boolean;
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
    flex: flex ? 1 : undefined,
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

function Avatar({
  displayName,
  size = 40,
  verified = false,
  ring,
}: {
  displayName: string;
  size?: number;
  verified?: boolean;
  ring?: Tone;
}): React.ReactElement {
  const theme = useTheme();
  const initial = (displayName.trim()[0] ?? '?').toUpperCase();
  const radius = size / 2;
  const ringTone = toneOf(theme, ring ?? 'neutral');
  const ringWidth = ring && ring !== 'neutral' ? 2 : verified ? 2 : 0;
  const ringColor = ring && ring !== 'neutral' ? ringTone.border : verified ? theme.colors.primary : 'transparent';
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${displayName}${verified ? ', verified identity' : ''}`}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        borderWidth: ringWidth,
        borderColor: ringColor,
        backgroundColor: theme.colors.surfaceElevated,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.onSurfaceElevated }}>
        {initial}
      </Text>
    </View>
  );
}

function SectionHeading({ title, count }: { title: string; count?: number }): React.ReactElement {
  const theme = useTheme();
  return (
    <Text
      allowFontScaling
      accessibilityRole="header"
      style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
    >
      {title}
      {count === undefined ? '' : ` (${count})`}
    </Text>
  );
}

function Banner({ text, tone = 'info' }: { text: string; tone?: 'info' | 'warn' }): React.ReactElement | null {
  const theme = useTheme();
  if (!text) return null;
  const border = tone === 'warn' ? theme.colors.error : theme.colors.outline;
  return (
    <View
      accessibilityRole="alert"
      style={{
        borderWidth: 1,
        borderColor: border,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.md,
        padding: theme.spacing.md,
      }}
    >
      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
        {text}
      </Text>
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
      {actionLabel && onAction ? (
        <Pill label={actionLabel} tone="primary" onPress={onAction} minHeight={44} />
      ) : null}
    </View>
  );
}

/** Hairline bento row with an optional switch or trailing pill. */
function Row({
  icon,
  iconTone = 'secondary',
  title,
  hint,
  mono,
  onPress,
  disabled = false,
  trailing = 'chevron',
  borderColor,
  children,
}: {
  icon?: IconName;
  iconTone?: Tone;
  title: string;
  hint?: string;
  mono?: string;
  onPress?: () => void;
  disabled?: boolean;
  trailing?: 'chevron' | 'none';
  borderColor?: string;
  children?: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, iconTone);
  const content = (
    <View style={styles.rowInner}>
      <View style={styles.rowIdentity}>
        {icon ? <Icon name={icon} color={colors.foreground} size={22} /> : null}
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
            {title}
          </Text>
          {hint ? (
            <Text allowFontScaling numberOfLines={2} style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              {hint}
            </Text>
          ) : null}
          {mono ? (
            <Text allowFontScaling selectable numberOfLines={2} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
              {mono}
            </Text>
          ) : null}
        </View>
      </View>
      {children}
      {trailing === 'chevron' ? <Icon name="chevron-right" color={theme.colors.onSurfaceVariant} size={20} /> : null}
    </View>
  );
  const style: StyleProp<ViewStyle> = {
    borderWidth: 1,
    borderColor: borderColor ?? theme.colors.outlineVariant,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.xl,
    padding: theme.spacing.lg,
    minHeight: 64,
  };
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Tappable label={title} hint={hint} disabled={disabled} onPress={onPress} style={[style, disabled ? { opacity: 0.5 } : null]}>
      {content}
    </Tappable>
  );
}

/** Real switch: role, checked state and a token-driven track and knob. */
function Switch({
  value,
  label,
  onToggle,
  disabled = false,
}: {
  value: boolean;
  label: string;
  onToggle: () => void;
  disabled?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Tappable
      role="switch"
      label={label}
      checked={value}
      disabled={disabled}
      haptic="selection"
      onPress={onToggle}
      style={{
        width: 52,
        height: 32,
        borderRadius: theme.radius.full,
        borderWidth: 1,
        borderColor: value ? theme.colors.primary : theme.colors.outlineVariant,
        backgroundColor: value ? theme.colors.primary : theme.colors.surfaceElevated,
        justifyContent: 'center',
        paddingHorizontal: 3,
      }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: theme.radius.full,
          backgroundColor: value ? theme.colors.onPrimary : theme.colors.outline,
          transform: [{ translateX: value ? 20 : 0 }],
        }}
      />
    </Tappable>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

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
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const devices = useResource(['devices'], listDevices);
  const contacts = useResource(['contacts'], listContacts);
  const me = useResource(['me'], getMe);

  const [status, setStatus] = useState<RealtimeStatus>(() => realtime.getStatus());
  const [stage, setStage] = useState<Confirm | null>(null);
  const [dialog, setDialog] = useState<Confirm | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});

  useEffect(() => realtime.subscribeStatus(setStatus), []);

  const privacy: PrivacySettings | undefined = me.data?.privacy;
  const deviceList = useMemo(() => devices.data ?? [], [devices.data]);
  const contactList = useMemo(() => contacts.data ?? [], [contacts.data]);
  const verified = useMemo(
    () => contactList.filter((contact) => contact.verified && !contact.fingerprintChanged),
    [contactList],
  );
  const unverified = useMemo(() => contactList.filter((contact) => !contact.verified), [contactList]);
  const changed = useMemo(() => contactList.filter((contact) => contact.fingerprintChanged), [contactList]);
  const blocked = useMemo(() => contactList.filter((contact) => contact.isBlocked), [contactList]);

  /** Trust Check codes are derived locally; a missing adapter says so. */
  useEffect(() => {
    let alive = true;
    const run = async (): Promise<void> => {
      const local = me.data?.identityFingerprint;
      if (!local) return;
      const next: Record<string, string> = {};
      for (const contact of verified) {
        if (!contact.fingerprint) continue;
        try {
          next[contact.id] = await safetyNumber(local, contact.fingerprint);
        } catch {
          // No adapter in this build: the row keeps its "unavailable" copy.
        }
      }
      if (alive) setCodes(next);
    };
    void run();
    return () => {
      alive = false;
    };
  }, [me.data?.identityFingerprint, verified]);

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
        await deleteMe('DELETE_ACCOUNT');
        router.replace('/(onboarding)/welcome');
      }
      setDialog(null);
      setStage(null);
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
      await setBlocked(contact.userId, !contact.isBlocked);
      contacts.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]} keyboardShouldPersistTaps="handled">
        {/* ---- Header ---- */}
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="back"
            onPress={() => router.back()}
            style={[styles.backButton, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}
          >
            <Icon name="chevron-left" color={theme.colors.onSurface} size={20} />
          </Pressable>
          <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
            >
              Security Centre
            </Text>
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
              @{me.data?.username ?? 'unknown'} · realtime {status}
            </Text>
          </View>
          <Pill
            label={me.data?.identityFingerprint ? 'Protected' : 'Unverified'}
            tone={me.data?.identityFingerprint ? 'success' : 'neutral'}
            leading="shield-check"
            accessibilityLabel={
              me.data?.identityFingerprint ? 'your identity fingerprint is stored' : 'no identity fingerprint stored'
            }
          />
        </View>

        <Banner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

        {loading ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Skeleton height={132} />
            <Skeleton />
            <Skeleton />
          </View>
        ) : null}
        {!loading && offline ? (
          <StateCard
            tone="error"
            title="offline"
            message="You are offline. Security state cannot be loaded or changed right now."
            actionLabel="retry"
            onAction={() => {
              devices.reload();
              contacts.reload();
              me.reload();
            }}
          />
        ) : null}
        {!loading && !offline && failure ? (
          <StateCard
            tone="error"
            title="security state unavailable"
            message={failure}
            actionLabel="retry"
            onAction={() => {
              devices.reload();
              contacts.reload();
              me.reload();
            }}
          />
        ) : null}

        {/* ---- This session ---- */}
        <View style={styles.section}>
          <SectionHeading title="This session" />
          <Row
            icon={status === 'connected' ? 'bolt' : 'wifi-off'}
            iconTone={status === 'connected' ? 'success' : 'danger'}
            title={`realtime: ${status}`}
            hint={
              status === 'connected'
                ? 'Events are delivered over the authenticated socket and acked one by one.'
                : 'The socket is not delivering events; actions still go over REST.'
            }
            trailing="none"
          />
        </View>

        {/* ---- Devices ---- */}
        <View style={styles.section}>
          <SectionHeading title="Devices" count={deviceList.length} />
          {deviceList.length === 0 ? (
            <StateCard
              title="no devices"
              message="Register this device so it can receive calls and notifications."
              actionLabel="reload"
              onAction={devices.reload}
            />
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {deviceList.map((device) => (
                <Row
                  key={device.id}
                  icon={device.revokedAt ? 'lock' : 'widget'}
                  iconTone={device.revokedAt ? 'neutral' : device.verified ? 'primary' : 'secondary'}
                  title={`${device.name} · ${device.platform}`}
                  hint={
                    device.revokedAt
                      ? `revoked ${new Date(device.revokedAt).toLocaleString()}`
                      : device.lastSeenAt
                        ? `active · seen ${new Date(device.lastSeenAt).toLocaleString()}`
                        : 'active'
                  }
                  mono={device.fingerprint}
                  trailing="none"
                >
                  <Pill
                    label={device.revokedAt ? 'revoked' : 'revoke'}
                    tone={device.revokedAt ? 'elevated' : 'danger'}
                    accessibilityLabel={`revoke ${device.name}`}
                    disabled={Boolean(device.revokedAt) || busy}
                    onPress={() => {
                      setStage({ kind: 'revoke-device', device });
                      setTyped('');
                    }}
                  />
                </Row>
              ))}
            </View>
          )}
        </View>

        {/* ---- Trust Check ---- */}
        <View
          style={{
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius['2xl'],
            padding: theme.spacing.xl,
            gap: theme.spacing.md,
          }}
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
            below is derived from both identity fingerprints on this device.
          </Text>
          {verified.length === 0 ? (
            <StateCard
              title="nothing verified"
              message="Compare a safety number in person, or scan their invite QR, to verify an identity."
              actionLabel="scan a QR code"
              onAction={() => router.push('/scan')}
            />
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {verified.map((contact) => (
                <View
                  key={contact.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: theme.spacing.md,
                    borderWidth: 1,
                    borderColor: theme.colors.outlineVariant,
                    backgroundColor: theme.colors.surfaceElevated,
                    borderRadius: theme.radius.xl,
                    padding: theme.spacing.md,
                  }}
                >
                  <View style={styles.rowIdentity}>
                    <Avatar displayName={contact.displayName} size={40} verified />
                    <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                      <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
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
              ))}
            </View>
          )}
        </View>

        {/* ---- Verified identities ---- */}
        <View style={styles.section}>
          <SectionHeading title="Verified identities" count={verified.length} />
          {verified.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              Nothing here yet.
            </Text>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {verified.map((contact) => (
                <Row
                  key={contact.id}
                  icon="shield-check"
                  iconTone="success"
                  title={contact.displayName}
                  hint={`@${contact.username}`}
                  mono={contact.fingerprint ?? 'no fingerprint stored'}
                  onPress={() => router.push(`/contacts/${contact.id}`)}
                >
                  <Pill label="verified" tone="success" />
                </Row>
              ))}
            </View>
          )}
        </View>

        {/* ---- Unverified identities ---- */}
        <View style={styles.section}>
          <SectionHeading title="Unverified identities" count={unverified.length} />
          {unverified.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              Everyone in your circle has been compared.
            </Text>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {unverified.map((contact) => (
                <Row
                  key={contact.id}
                  icon="shield-check"
                  iconTone="secondary"
                  title={contact.displayName}
                  hint={`@${contact.username} · encrypted, identity not compared`}
                  onPress={() => router.push(`/contacts/${contact.id}`)}
                >
                  <Pill
                    label="verify"
                    tone="primary"
                    accessibilityLabel={`verify ${contact.displayName}`}
                    onPress={() => router.push(`/scan?contact=${encodeURIComponent(contact.id)}`)}
                  />
                </Row>
              ))}
            </View>
          )}
        </View>

        {/* ---- Fingerprint changes ---- */}
        <View style={styles.section}>
          <SectionHeading title="Fingerprint changes" count={changed.length} />
          {changed.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              No identity has changed since it was verified.
            </Text>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {changed.map((contact) => (
                <Row
                  key={contact.id}
                  icon="alert"
                  iconTone="danger"
                  title={contact.displayName}
                  hint="identity changed — compare the safety number again before sending anything"
                  mono={contact.fingerprint ?? 'no fingerprint stored'}
                  borderColor={theme.colors.error}
                  onPress={() => router.push(`/contacts/${contact.id}`)}
                  trailing="none"
                >
                  <Pill
                    label="re-verify"
                    tone="danger"
                    accessibilityLabel={`re-verify ${contact.displayName}`}
                    onPress={() => router.push(`/scan?contact=${encodeURIComponent(contact.id)}`)}
                  />
                </Row>
              ))}
            </View>
          )}
        </View>

        {/* ---- Privacy settings ---- */}
        <View style={styles.section}>
          <SectionHeading title="Privacy" />
          {!privacy ? (
            <StateCard
              title="privacy settings unavailable"
              message="The server did not return your privacy settings, so they cannot be shown or changed here."
              actionLabel="retry"
              onAction={me.reload}
            />
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              <Row title="read receipts" trailing="none" icon="check" iconTone="secondary">
                <Switch
                  value={privacy.readReceipts}
                  label="read receipts"
                  disabled={busy}
                  onToggle={() => void setPrivacy({ readReceipts: !privacy.readReceipts })}
                />
              </Row>
              <Row title="play receipts" trailing="none" icon="check" iconTone="secondary">
                <Switch
                  value={privacy.playReceipts}
                  label="play receipts"
                  disabled={busy}
                  onToggle={() => void setPrivacy({ playReceipts: !privacy.playReceipts })}
                />
              </Row>
              <Row title="allow address book discovery" trailing="none" icon="users" iconTone="secondary">
                <Switch
                  value={privacy.allowAddressBookDiscovery}
                  label="allow address book discovery"
                  disabled={busy}
                  onToggle={() =>
                    void setPrivacy({ allowAddressBookDiscovery: !privacy.allowAddressBookDiscovery })
                  }
                />
              </Row>
              <Row
                title="last seen visible to"
                mono={`${privacy.lastSeen} · tap to change`}
                icon="clock"
                onPress={() =>
                  void setPrivacy({
                    lastSeen: LAST_SEEN[(LAST_SEEN.indexOf(privacy.lastSeen) + 1) % LAST_SEEN.length] ?? 'contacts',
                  })
                }
                trailing="none"
              />
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                transcription: {stateOf('FEATURE_TRANSCRIPTION')} — Transcription is not available yet.
              </Text>
            </View>
          )}
        </View>

        {/* ---- Blocked ---- */}
        <View style={styles.section}>
          <SectionHeading title="Blocked" count={blocked.length} />
          {blocked.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              Nobody is blocked.
            </Text>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {blocked.map((contact) => (
                <Row
                  key={contact.id}
                  icon="close"
                  iconTone="neutral"
                  title={contact.displayName}
                  hint={`@${contact.username}`}
                  trailing="none"
                >
                  <Pill
                    label="unblock"
                    tone="danger"
                    accessibilityLabel={`unblock ${contact.displayName}`}
                    disabled={busy}
                    onPress={() => void toggleBlock(contact)}
                  />
                </Row>
              ))}
            </View>
          )}
        </View>

        {/* ---- Account ---- */}
        <View style={styles.section}>
          <SectionHeading title="Account" />
          <Row
            title="multi-device"
            mono={`rollout state: ${stateOf('FEATURE_MULTIDEVICE')}`}
            icon="widget"
            trailing="none"
          />
          <Pill
            label="delete account"
            tone="danger"
            accessibilityLabel="delete your account"
            disabled={busy}
            onPress={() => {
              setStage({ kind: 'delete-account' });
              setTyped('');
            }}
            minHeight={52}
            flex
          />
        </View>
      </ScrollView>

      {/* ---- Step 1: the phrase ---- */}
      {stage ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            borderTopWidth: 1,
            borderColor: stage.kind === 'delete-account' ? theme.colors.error : theme.colors.outlineVariant,
            backgroundColor: theme.colors.surface,
            padding: theme.spacing.xl,
            gap: theme.spacing.md,
          }}
        >
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
          >
            type {PHRASES[stage.kind]} to continue
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
            {stage.kind === 'revoke-device'
              ? `Revoking ${stage.device?.name ?? 'this device'} signs it out immediately and deletes its key material.`
              : 'Deleting your account removes your identity, devices, contacts and every Drop you sent or received.'}
          </Text>
          <TextInput
            accessibilityLabel={`confirmation phrase ${PHRASES[stage.kind]}`}
            placeholder={PHRASES[stage.kind]}
            placeholderTextColor={theme.colors.outline}
            autoCapitalize="characters"
            autoCorrect={false}
            value={typed}
            onChangeText={setTyped}
            style={[
              styles.input,
              { borderColor: theme.colors.outlineVariant, color: theme.colors.onSurface },
            ]}
          />
          <View style={styles.phraseActions}>
            <Pill
              label="cancel"
              accessibilityLabel="cancel"
              onPress={() => {
                setStage(null);
                setTyped('');
              }}
              minHeight={48}
              flex
            />
            <Pill
              label="continue"
              tone="danger"
              accessibilityLabel="continue to confirmation"
              disabled={typed.trim().toUpperCase() !== PHRASES[stage.kind]}
              onPress={() => setDialog(stage)}
              minHeight={48}
              flex
            />
          </View>
        </View>
      ) : null}

      {/* ---- Step 2: the confirmation dialog ---- */}
      <Modal visible={dialog !== null} transparent animationType="fade" onRequestClose={() => setDialog(null)} statusBarTranslucent>
        <View style={styles.backdropWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="cancel"
            onPress={() => setDialog(null)}
            style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.onBackground, opacity: 0.5 }]}
          />
          {dialog ? (
            <View
              accessibilityViewIsModal
              style={{
                width: '100%',
                borderWidth: 1,
                borderColor: theme.colors.error,
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.lg,
                padding: theme.spacing.xl,
                gap: theme.spacing.md,
              }}
            >
              <Text
                allowFontScaling
                accessibilityRole="header"
                style={{ ...theme.typography['headline-md'], color: theme.colors.onSurface }}
              >
                {dialog.kind === 'delete-account' ? 'delete your account?' : 'revoke this device?'}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
                {dialog.kind === 'delete-account'
                  ? 'This cannot be undone. Every Drop, capsule, wave and contact relationship is removed.'
                  : 'The device is signed out immediately and its key material is deleted.'}
              </Text>
              <Text
                allowFontScaling
                style={{ ...theme.typography['mono-sm'], color: theme.colors.error, textTransform: 'uppercase' }}
              >
                type {PHRASES[dialog.kind]} to confirm
              </Text>
              <View style={styles.phraseActions}>
                <Pill
                  label="cancel"
                  accessibilityLabel="cancel"
                  onPress={() => setDialog(null)}
                  minHeight={48}
                  flex
                />
                <Pill
                  label={dialog.kind === 'delete-account' ? 'delete account' : 'revoke device'}
                  tone="danger"
                  accessibilityLabel={dialog.kind === 'delete-account' ? 'delete account' : 'revoke device'}
                  disabled={busy}
                  onPress={() => void execute()}
                  minHeight={48}
                  flex
                />
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 20, flexGrow: 1 },
  header: { paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  backButton: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 8 },
  trustHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  phraseActions: { flexDirection: 'row', gap: 12 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 48 },
  backdropWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});