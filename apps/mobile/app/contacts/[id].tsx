/**
 * Contact card: the real Trust Check state, the safety number, a real encrypted
 * call, favourites, local notes, block and delete.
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
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { isEnabled, stateOf } from '@hushh/config';
import type { Contact } from '@hushh/contracts';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, type Theme } from '~/theme';
import { routeParam, useResource } from '../_layout';
import { getMe } from '~/services/auth';
import { deleteContact, listContacts, setBlocked, updateContact, verifyContact } from '~/services/contacts';
import { safetyNumber } from '~/services/devices';
import { startCall } from '~/services/calls';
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
  minHeight = 44,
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

function IconCircle({
  icon,
  label,
  tone = 'neutral',
  onPress,
}: {
  icon: IconName;
  label: string;
  tone?: Tone;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, tone);
  return (
    <Tappable
      label={label}
      onPress={onPress}
      style={{
        width: 40,
        height: 40,
        borderRadius: theme.radius.full,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={icon} color={colors.foreground} size={20} />
    </Tappable>
  );
}

function Avatar({
  displayName,
  avatarUrl,
  size = 80,
  verified = false,
  availability,
}: {
  displayName: string;
  avatarUrl?: string | null;
  size?: number;
  verified?: boolean;
  availability?: Contact['availability'];
}): React.ReactElement {
  const theme = useTheme();
  const initial = (displayName.trim()[0] ?? '?').toUpperCase();
  const radius = size / 2;
  const ringWidth = verified ? 2 : 0;
  const ringColor = verified ? theme.colors.primary : 'transparent';
  const dot =
    availability === 'available'
      ? theme.colors.success
      : availability === 'busy'
        ? theme.colors.error
        : theme.colors.onSurfaceVariant;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${displayName}${verified ? ', verified identity' : ''}`}
      style={{ width: size, height: size }}
    >
      {avatarUrl ? (
        <Image
          source={{ uri: avatarUrl }}
          style={{ width: size, height: size, borderRadius: radius, borderWidth: ringWidth, borderColor: ringColor }}
        />
      ) : (
        <View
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
          <Text allowFontScaling style={{ ...theme.typography['headline-md'], color: theme.colors.onSurfaceElevated }}>
            {initial}
          </Text>
        </View>
      )}
      {availability && availability !== 'hidden' ? (
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: Math.max(10, size / 4),
            height: Math.max(10, size / 4),
            borderRadius: theme.radius.full,
            backgroundColor: dot,
            borderWidth: 3,
            borderColor: theme.colors.background,
          }}
        />
      ) : null}
    </View>
  );
}

function SectionHeading({ title }: { title: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <Text
      allowFontScaling
      accessibilityRole="header"
      style={{
        ...theme.typography['label-sm'],
        color: theme.colors.onSurfaceVariant,
        textTransform: 'uppercase',
        letterSpacing: 0.8,
        paddingTop: theme.spacing.md,
      }}
    >
      {title}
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
      {actionLabel && onAction ? <Pill label={actionLabel} tone="primary" onPress={onAction} /> : null}
    </View>
  );
}

/** Hairline card: 1px outline-variant on `surface`. */
function Card({
  style,
  children,
  borderColor,
}: {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  borderColor?: string;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={[
        {
          borderWidth: 1,
          borderColor: borderColor ?? theme.colors.outlineVariant,
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.xl,
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function ContactRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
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
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <Skeleton height={132} />
        <Skeleton />
        <Skeleton />
      </View>
    );
  }

  if (contacts.offline || me.offline) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <StateCard
          tone="error"
          title="offline"
          message="You are offline. This contact cannot be loaded or changed."
          actionLabel="retry"
          onAction={() => {
            contacts.reload();
            me.reload();
          }}
        />
      </View>
    );
  }

  if (!contact) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <StateCard
          title="contact not found"
          message="This contact is not in your circle on this device."
          actionLabel="open circle"
          onAction={() => router.push('/(main)/circle')}
        />
      </View>
    );
  }

  const state: 'changed' | 'verified' | 'unverified' = contact.fingerprintChanged
    ? 'changed'
    : contact.verified
      ? 'verified'
      : 'unverified';

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconCircle icon="chevron-left" label="back" tone="neutral" onPress={() => router.back()} />
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground, flex: 1 }}
        >
          {contact.displayName}
        </Text>
        <Pill
          label={state === 'verified' ? 'verified' : state === 'changed' ? 'identity changed' : 'not verified'}
          tone={state === 'verified' ? 'success' : state === 'changed' ? 'danger' : 'neutral'}
          leading="shield-check"
          accessibilityLabel={`trust check state: ${state}`}
        />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        {/* ---- Identity ---- */}
        <View style={styles.identity}>
          <Avatar
            displayName={contact.displayName}
            avatarUrl={contact.avatarUrl}
            size={80}
            verified={contact.verified}
            availability={contact.availability}
          />
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground, textAlign: 'center' }}
          >
            {contact.displayName}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            @{contact.username} · availability {contact.availability}
            {contact.lastContactAt ? ` · last contact ${new Date(contact.lastContactAt).toLocaleString()}` : ''}
          </Text>
        </View>

        <Banner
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

        {/* ---- Trust Check ---- */}
        <Card borderColor={state === 'changed' ? theme.colors.error : undefined}>
          <SectionHeading title="Trust Check" />
          <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
            Read the code below out loud to {contact.displayName} on a call, or scan their QR in person. Matching codes
            mean nobody is listening in; a changed fingerprint means the key is not the one you compared.
          </Text>
          <Text allowFontScaling selectable style={{ ...theme.typography['mono-md'], color: theme.colors.primary }}>
            {safety ?? 'unavailable — both fingerprints are needed'}
          </Text>
          <Text allowFontScaling selectable style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            their fingerprint: {contact.fingerprint ?? 'unknown'}
          </Text>
          <Text allowFontScaling selectable style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            yours: {me.data?.identityFingerprint ?? 'unknown'}
          </Text>
        </Card>

        {/* ---- Actions ---- */}
        <View style={styles.actions}>
          <Pill
            label="Call"
            tone="primary"
            leading="phone"
            accessibilityLabel={`call ${contact.displayName}`}
            disabled={busy || contact.isBlocked}
            onPress={() =>
              void run(async () => {
                if (!isEnabled('FEATURE_CALLS')) {
                  setNotice('Calls are not available yet. Rollout state for FEATURE_CALLS is off.');
                  return;
                }
                const call = await startCall({ calleeId: contact.userId });
                router.push(`/call/${call.id}`);
              })
            }
            flex
          />
          <Pill
            label="Drop"
            leading="mic"
            accessibilityLabel={`send a voice drop to ${contact.displayName}`}
            disabled={busy || contact.isBlocked}
            onPress={() => router.push(`/conversation/${contact.id}?record=1`)}
            flex
          />
        </View>

        <View style={styles.actions}>
          <Pill
            label="Verify with QR"
            accessibilityLabel={`verify ${contact.displayName} by scanning their QR code`}
            disabled={busy}
            onPress={() => router.push(`/scan?contact=${encodeURIComponent(contact.id)}`)}
            flex
          />
          <Pill
            label="Mark verified"
            accessibilityLabel={`mark ${contact.displayName} verified using the fingerprint shown above`}
            disabled={busy || !contact.fingerprint}
            onPress={() =>
              void run(async () => {
                const result = await verifyContact(contact.userId, { fingerprint: contact.fingerprint ?? '' });
                if (!result.verified) setNotice('That fingerprint does not match the server identity for this contact.');
              })
            }
            flex
          />
        </View>

        <View style={styles.actions}>
          <Pill
            label={contact.isFavourite ? 'unpin' : 'pin'}
            leading={contact.isFavourite ? 'check' : 'plus'}
            accessibilityLabel={contact.isFavourite ? 'remove from favourites' : 'add to favourites'}
            disabled={busy}
            onPress={() => void run(() => updateContact(contact.id, { isFavourite: !contact.isFavourite }))}
            flex
          />
          <Pill
            label={contact.isBlocked ? 'unblock' : 'block'}
            tone="danger"
            accessibilityLabel={contact.isBlocked ? `unblock ${contact.displayName}` : `block ${contact.displayName}`}
            disabled={busy}
            onPress={() => void run(() => setBlocked(contact.userId, !contact.isBlocked))}
            flex
          />
        </View>

        {/* ---- Local note ---- */}
        <Card>
          <SectionHeading title="Local note" />
          <TextInput
            accessibilityLabel="local note"
            placeholder="note to self — never leaves this device"
            placeholderTextColor={theme.colors.outline}
            multiline
            value={notes}
            onChangeText={setNotes}
            style={[styles.input, { borderColor: theme.colors.outlineVariant, color: theme.colors.onSurface }]}
          />
          <Pill
            label="save note"
            tone="primary"
            accessibilityLabel="save local note"
            disabled={busy}
            onPress={() => void run(() => updateContact(contact.id, { localNotes: notes }))}
          />
        </Card>

        {/* ---- Danger zone ---- */}
        <Pill
          label="remove contact"
          tone="danger"
          accessibilityLabel={`delete ${contact.displayName} from your circle`}
          disabled={busy}
          onPress={() => void run(() => deleteContact(contact.id)).then(() => router.back())}
          minHeight={52}
          flex
        />

        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          calls rollout: {stateOf('FEATURE_CALLS')} · drops rollout: {stateOf('FEATURE_VOICE_DROPS')}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 16, flexGrow: 1 },
  identity: { alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', gap: 12 },
  input: { borderWidth: 1, borderRadius: 16, padding: 12, minHeight: 88, textAlignVertical: 'top' },
});