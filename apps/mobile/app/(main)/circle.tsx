/**
 * Circle: every contact, favourites first, with the real Trust Check state
 * (verified / identity changed / not verified), real block + favourite calls,
 * the incoming contact-request queue and the QR invite / scan entries.
 *
 * Visual system: "Tactile Bento" — see
 * docs/design/stitch/i._circle_contacts/code.html and
 * docs/design/stitch/hushh_design_system.md. Every colour, type ramp, radius
 * and duration comes from `src/theme/tokens.ts`; nothing is hardcoded.
 */
import React, { useMemo, useState } from 'react';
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
import { useRouter } from 'expo-router';
import Svg, { Circle, Line } from 'react-native-svg';
import { z } from 'zod';
import { ContactRequestSchema, type Contact, type ContactRequest } from '@hushh/contracts';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, type Theme } from '~/theme';
import { useResource } from '../_layout';
import { startCall } from '~/services/calls';
import {
  acceptContact,
  listContacts,
  rejectContact,
  setBlocked,
  updateContact,
} from '~/services/contacts';
import { apiRequest, errorMessage } from '~/services/api-client';
import { isEnabled } from '@hushh/config';

type Filter = 'all' | 'favourites' | 'unverified' | 'blocked';

const FILTERS: readonly { key: Filter; label: string }[] = [
  { key: 'all', label: 'all' },
  { key: 'favourites', label: 'favourites' },
  { key: 'unverified', label: 'unverified' },
  { key: 'blocked', label: 'blocked' },
];

/** The server splits the pending request queue into the two directions. */
const RequestsSchema = z.object({
  incoming: z.array(ContactRequestSchema),
  outgoing: z.array(ContactRequestSchema),
});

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

/** Rounded-full pill: hairline by default, filled when `tone` is a colour. */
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

/** 40px circular control, the Stitch action button. */
function IconCircle({
  icon,
  label,
  tone = 'elevated',
  onPress,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  tone?: Tone;
  onPress: () => void;
  disabled?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, tone);
  return (
    <Tappable
      label={label}
      disabled={disabled}
      onPress={onPress}
      style={[
        {
          width: 40,
          height: 40,
          borderRadius: theme.radius.full,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.background,
          alignItems: 'center',
          justifyContent: 'center',
        },
        disabled ? { opacity: 0.45 } : null,
      ]}
    >
      <Icon name={icon} color={colors.foreground} size={18} />
    </Tappable>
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

/** Search glyph: the icon set is vector-only and has no magnifier. */
function SearchGlyph(): React.ReactElement {
  const theme = useTheme();
  return (
    <Svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
      <Circle cx="9" cy="9" r="5.5" stroke={theme.colors.onSurfaceVariant} strokeWidth="1.6" fill="none" />
      <Line x1="13.4" y1="13.4" x2="18" y2="18" stroke={theme.colors.onSurfaceVariant} strokeWidth="1.6" strokeLinecap="round" />
    </Svg>
  );
}

/** Deterministic initial-based avatar with the verified ring and presence dot. */
function Avatar({
  displayName,
  avatarUrl,
  size = 48,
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
          <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.onSurfaceElevated }}>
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
            width: Math.max(8, size / 4),
            height: Math.max(8, size / 4),
            borderRadius: theme.radius.full,
            backgroundColor: dot,
            borderWidth: 2,
            borderColor: theme.colors.surface,
          }}
        />
      ) : null}
    </View>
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

/** One card for loading / offline / error / empty — no dead controls anywhere. */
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
        borderRadius: theme.radius.xl,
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

/** Middle-truncated fingerprint for the compact request card (full value is on the contact card). */
function truncateMiddle(value: string): string {
  if (value.length <= 20) return value;
  return `${value.slice(0, 8)}…${value.slice(-8)}`;
}

/** The contact's own status string wins; availability is the fallback. */
function presenceLabel(contact: Contact): string {
  if (contact.status && contact.status.trim().length > 0) return contact.status.trim();
  if (contact.availability === 'available') return 'Available';
  if (contact.availability === 'busy') return 'Busy';
  if (contact.availability === 'offline') return 'Offline';
  return 'Hidden';
}

export default function CircleRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const contacts = useResource(['contacts'], listContacts);
  const requests = useResource(['contact-requests'], loadContactRequests);

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const list = contacts.data ?? [];
  const favourites = useMemo(() => list.filter((contact) => contact.isFavourite), [list]);
  const unverifiedCount = useMemo(() => list.filter((contact) => !contact.verified).length, [list]);
  const blocked = useMemo(() => list.filter((contact) => contact.isBlocked), [list]);
  const incoming = useMemo(
    () => (requests.data?.incoming ?? []).filter((request) => request.direction === 'incoming'),
    [requests.data],
  );

  const visible = useMemo(() => {
    const byFilter = list.filter((contact) => {
      if (filter === 'favourites') return contact.isFavourite;
      if (filter === 'unverified') return !contact.verified;
      if (filter === 'blocked') return contact.isBlocked;
      return !contact.isBlocked;
    });
    const needle = query.trim().toLowerCase();
    if (!needle) return byFilter;
    return byFilter.filter(
      (contact) =>
        contact.displayName.toLowerCase().includes(needle) || contact.username.toLowerCase().includes(needle),
    );
  }, [list, filter, query]);

  const toggleFavourite = async (contact: Contact): Promise<void> => {
    setBusyId(contact.id);
    setNotice(null);
    try {
      await updateContact(contact.id, { isFavourite: !contact.isFavourite });
      contacts.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  const toggleBlock = async (contact: Contact): Promise<void> => {
    setBusyId(contact.id);
    setNotice(null);
    try {
      await setBlocked(contact.userId, !contact.isBlocked);
      contacts.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  const call = async (contact: Contact): Promise<void> => {
    setBusyId(contact.id);
    setNotice(null);
    try {
      if (!isEnabled('FEATURE_CALLS')) {
        setNotice('Calls are not available yet. Rollout state for FEATURE_CALLS is off.');
        return;
      }
      const started = await startCall({ calleeId: contact.userId });
      router.push(`/call/${started.id}`);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  const respond = async (request: ContactRequest, accept: boolean): Promise<void> => {
    setBusyId(request.id);
    setNotice(null);
    try {
      if (accept) await acceptContact(request.id);
      else await rejectContact(request.id);
      requests.reload();
      contacts.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
          >
            Circle
          </Text>
          <View style={styles.headerActions}>
            <Pill
              label="Invite"
              leading="qr"
              accessibilityLabel="show your invite QR code"
              onPress={() => router.push('/qr')}
            />
            <Pill
              label="Scan"
              accessibilityLabel="scan a contact QR code"
              onPress={() => router.push('/scan')}
            />
          </View>
        </View>

        {/* input-field-icon: search, rounded-full hairline pill */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.sm,
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.full,
            paddingLeft: theme.spacing.md + 28,
            paddingRight: theme.spacing.lg,
            minHeight: 48,
          }}
        >
          <View style={{ position: 'absolute', left: theme.spacing.lg }}>
            <SearchGlyph />
          </View>
          <TextInput
            accessibilityLabel="search your circle"
            placeholder="Search Circle or @username..."
            placeholderTextColor={theme.colors.outline}
            autoCapitalize="none"
            autoCorrect={false}
            value={query}
            onChangeText={setQuery}
            style={{
              ...theme.typography['body-md'],
              color: theme.colors.onSurface,
              flex: 1,
              paddingVertical: theme.spacing.md,
            }}
          />
        </View>

        <View style={styles.filters}>
          {FILTERS.map((option) => (
            <Pill
              key={option.key}
              label={option.label}
              tone={filter === option.key ? 'primary' : 'neutral'}
              accessibilityLabel={`filter ${option.key}`}
              onPress={() => setFilter(option.key)}
            />
          ))}
        </View>

        <Banner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

        {contacts.loading ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </View>
        ) : null}
        {!contacts.loading && contacts.offline ? (
          <StateCard
            tone="error"
            title="offline"
            message="You are offline. Your circle cannot be loaded right now."
            actionLabel="retry"
            onAction={contacts.reload}
          />
        ) : null}
        {!contacts.loading && !contacts.offline && contacts.error ? (
          <StateCard
            tone="error"
            title="could not load your circle"
            message={contacts.error}
            actionLabel="retry"
            onAction={contacts.reload}
          />
        ) : null}

        {/* ---- Requests ---- */}
        {!contacts.loading && !contacts.offline && !contacts.error ? (
          requests.loading ? (
            <Skeleton height={64} />
          ) : requests.offline ? null : requests.error ? (
            <StateCard
              tone="error"
              title="requests unavailable"
              message={requests.error}
              actionLabel="retry"
              onAction={requests.reload}
            />
          ) : incoming.length === 0 ? null : (
            <View style={styles.section}>
              <SectionHeading title="Requests" count={incoming.length} />
              <View style={{ gap: theme.spacing.sm }}>
                {incoming.map((request) => (
                  <View
                    key={request.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: theme.spacing.md,
                      borderWidth: 1,
                      borderColor: theme.colors.outlineVariant,
                      backgroundColor: theme.colors.surface,
                      borderRadius: theme.radius.xl,
                      padding: theme.spacing.md,
                    }}
                  >
                    <Avatar displayName={request.displayName} size={44} />
                    <View style={styles.rowText}>
                      <Text
                        allowFontScaling
                        numberOfLines={1}
                        style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
                      >
                        {request.displayName}
                      </Text>
                      <Text
                        allowFontScaling
                        numberOfLines={1}
                        style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                      >
                        @{request.username} · wants to connect
                      </Text>
                      <Text
                        allowFontScaling
                        numberOfLines={1}
                        accessibilityLabel={`identity fingerprint ${request.fingerprint}`}
                        style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                      >
                        {truncateMiddle(request.fingerprint)}
                      </Text>
                    </View>
                    <View style={styles.rowActions}>
                      <Pill
                        label="accept"
                        tone="primary"
                        accessibilityLabel={`accept ${request.displayName}`}
                        disabled={busyId === request.id}
                        onPress={() => void respond(request, true)}
                      />
                      <Pill
                        label="decline"
                        accessibilityLabel={`decline ${request.displayName}`}
                        disabled={busyId === request.id}
                        onPress={() => void respond(request, false)}
                      />
                    </View>
                  </View>
                ))}
              </View>
            </View>
          )
        ) : null}

        {/* ---- Favourites ---- */}
        {!contacts.loading && !contacts.offline && !contacts.error ? (
          <View style={styles.section}>
            <SectionHeading title="Favourites" count={favourites.length} />
            {favourites.length === 0 ? (
              <StateCard
                title="no favourites yet"
                message="Pin someone from All Contacts and they appear here with one-tap call and Drop."
                actionLabel="show all"
                onAction={() => setFilter('all')}
              />
            ) : (
              <View style={{ gap: theme.spacing.sm }}>
                {favourites.map((contact) => (
                  <Tappable
                    key={contact.id}
                    label={`open ${contact.displayName}`}
                    hint="opens the contact card"
                    onPress={() => router.push(`/contacts/${contact.id}`)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: theme.spacing.md,
                      borderWidth: 1,
                      borderColor: theme.colors.outlineVariant,
                      backgroundColor: theme.colors.surface,
                      borderRadius: theme.radius.xl,
                      padding: theme.spacing.md,
                    }}
                  >
                    <View style={styles.identity}>
                      <Avatar
                        displayName={contact.displayName}
                        avatarUrl={contact.avatarUrl}
                        size={48}
                        verified={contact.verified}
                        availability={contact.availability}
                      />
                      <View style={styles.rowText}>
                        <View style={styles.nameLine}>
                          <Text
                            allowFontScaling
                            numberOfLines={1}
                            style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
                          >
                            {contact.displayName}
                          </Text>
                          {contact.verified ? (
                            <Icon name="shield-check" color={theme.colors.success} size={16} />
                          ) : null}
                        </View>
                        <Text
                          allowFontScaling
                          numberOfLines={1}
                          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                        >
                          @{contact.username} · {presenceLabel(contact)}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.rowActions}>
                      <IconCircle
                        icon="phone"
                        label={`call ${contact.displayName}`}
                        disabled={busyId === contact.id}
                        onPress={() => void call(contact)}
                      />
                      <IconCircle
                        icon="mic"
                        label={`send a Drop to ${contact.displayName}`}
                        tone="primary"
                        onPress={() => router.push(`/conversation/${contact.id}?record=1`)}
                      />
                      <Pill
                        label="unpin"
                        accessibilityLabel={`remove ${contact.displayName} from favourites`}
                        disabled={busyId === contact.id}
                        onPress={() => void toggleFavourite(contact)}
                      />
                    </View>
                  </Tappable>
                ))}
              </View>
            )}
          </View>
        ) : null}

        {/* ---- All contacts ---- */}
        {!contacts.loading && !contacts.offline && !contacts.error ? (
          <View style={styles.section}>
            <SectionHeading title="All Contacts" count={visible.length} />
            {visible.length === 0 ? (
              <StateCard
                title={query ? 'no match' : filter === 'blocked' ? 'nobody is blocked' : 'your circle is empty'}
                message={
                  query
                    ? 'No contact matches that search.'
                    : filter === 'blocked'
                      ? 'Blocking is available on any contact card.'
                      : 'Add someone by scanning their invite QR code, or by username from their contact card.'
                }
                actionLabel={query ? 'clear search' : 'scan a QR code'}
                onAction={() => (query ? setQuery('') : router.push('/scan'))}
              />
            ) : (
              <View style={{ gap: theme.spacing.sm }}>
                {visible.map((contact) => (
                  <Tappable
                    key={contact.id}
                    label={`open ${contact.displayName}`}
                    hint="opens the contact card"
                    onPress={() => router.push(`/contacts/${contact.id}`)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: theme.spacing.md,
                      borderWidth: 1,
                      borderColor: contact.fingerprintChanged ? theme.colors.error : theme.colors.outlineVariant,
                      backgroundColor: theme.colors.surface,
                      borderRadius: theme.radius.xl,
                      padding: theme.spacing.lg,
                    }}
                  >
                    <View style={styles.identity}>
                      <Avatar
                        displayName={contact.displayName}
                        avatarUrl={contact.avatarUrl}
                        size={44}
                        verified={contact.verified}
                        availability={contact.availability}
                      />
                      <View style={styles.rowText}>
                        <View style={styles.nameLine}>
                          <Text
                            allowFontScaling
                            numberOfLines={1}
                            style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
                          >
                            {contact.displayName}
                          </Text>
                          {contact.fingerprintChanged ? (
                            <Icon name="alert" color={theme.colors.error} size={16} />
                          ) : null}
                        </View>
                        <Text
                          allowFontScaling
                          numberOfLines={1}
                          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                        >
                          @{contact.username} · {presenceLabel(contact)}
                          {contact.fingerprintChanged ? ' · identity changed' : ''}
                          {contact.isBlocked ? ' · blocked' : ''}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.rowActions}>
                      {contact.isBlocked ? (
                        <Pill
                          label="unblock"
                          tone="danger"
                          accessibilityLabel={`unblock ${contact.displayName}`}
                          disabled={busyId === contact.id}
                          onPress={() => void toggleBlock(contact)}
                        />
                      ) : (
                        <>
                          <Pill
                            label="Drop"
                            accessibilityLabel={`send a Drop to ${contact.displayName}`}
                            onPress={() => router.push(`/conversation/${contact.id}?record=1`)}
                          />
                          <Pill
                            label={contact.isFavourite ? 'unpin' : 'pin'}
                            tone={contact.isFavourite ? 'elevated' : 'neutral'}
                            accessibilityLabel={
                              contact.isFavourite
                                ? `remove ${contact.displayName} from favourites`
                                : `add ${contact.displayName} to favourites`
                            }
                            disabled={busyId === contact.id}
                            onPress={() => void toggleFavourite(contact)}
                          />
                        </>
                      )}
                    </View>
                  </Tappable>
                ))}
              </View>
            )}
          </View>
        ) : null}

        <View style={styles.footnote}>
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            {list.length} contact{list.length === 1 ? '' : 's'} · {unverifiedCount} unverified · {blocked.length} blocked
            {contacts.offline ? ' · offline' : ''}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

/** GET /contacts/requests. `services/contacts.ts` owns the accept/reject pair. */
async function loadContactRequests(): Promise<z.infer<typeof RequestsSchema>> {
  return apiRequest({
    method: 'GET',
    path: '/contacts/requests',
    schema: RequestsSchema,
  });
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 40,
    gap: 16,
    flexGrow: 1,
  },
  header: { paddingTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  section: { gap: 12 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' },
  footnote: { paddingTop: 4, alignItems: 'center' },
});