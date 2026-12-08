/**
 * HUSHH Home: the Tactile Bento home screen — wordmark + availability pill,
 * the voice instrument, Circle favourites, recent Drops, upcoming capsules and
 * the queued-outbox notice. Every control calls a service or navigates.
 *
 * Visual reference: docs/design/stitch/d._home/code.html
 * Page margins 20, section gaps 28, bento gutters 12.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WaveLoading } from '~/components/WaveLoading';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isEnabled } from '@hushh/config';
import { Icon } from '~/design';
import {
  BottomSheet,
  ContactAvatar,
  EmptyState,
  EncryptedBadge,
  ErrorState,
  WidgetPreview,
} from '~/components';
import { useFontsReady, useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, unavailableMessage, useResource } from '../_layout';
import { getMe, updateMe } from '~/services/auth';
import { listContacts } from '~/services/contacts';
import { listCapsules } from '~/services/capsules';
import { flushOutbox, pendingCount } from '~/services/outbox';
import { startCall } from '~/services/calls';
import { recallLastTarget, rememberLastTarget } from '~/services/last-target';
import { errorMessage } from '~/services/api-client';
import type { Contact } from '@hushh/contracts';

type SheetFor = 'call' | 'drop' | null;

/** Waveform bars in the voice instrument, heights and roles from the Stitch home. */
const INSTRUMENT_BARS = [
  { height: 12, tone: 'quiet' },
  { height: 20, tone: 'quiet' },
  { height: 32, tone: 'primary' },
  { height: 16, tone: 'primary' },
  { height: 40, tone: 'primary' },
  { height: 24, tone: 'secondary' },
  { height: 16, tone: 'quiet' },
  { height: 12, tone: 'quiet' },
] as const;

/** Inline player bars, from the Stitch New Drop card. */
const DROP_BARS = [12, 20, 28, 16, 24, 12, 20, 8, 16] as const;

export default function HomeRoute(): React.ReactElement {
  const theme = useTheme();
  const fontsReady = useFontsReady();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const me = useResource(['me'], getMe);
  const contacts = useResource(['contacts'], listContacts);
  const capsules = useResource(['capsules'], listCapsules);
  const outbox = useResource(['outbox', 'pending'], pendingCount);

  const [sheetFor, setSheetFor] = useState<SheetFor>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastTargetUserId, setLastTargetUserId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void recallLastTarget().then((stored) => {
      if (alive) setLastTargetUserId(stored);
    });
    return () => {
      alive = false;
    };
  }, []);

  const loading = me.loading || contacts.loading || capsules.loading;
  const offline = me.offline || contacts.offline || capsules.offline;
  const failure = me.error ?? contacts.error ?? capsules.error;

  const contactList = useMemo<Contact[]>(() => contacts.data ?? [], [contacts.data]);
  const recent = useMemo(
    () =>
      [...contactList]
        .filter((contact) => !contact.isBlocked)
        .sort((a, b) => (b.lastContactAt ?? '').localeCompare(a.lastContactAt ?? ''))
        .slice(0, 5),
    [contactList],
  );
  const favourites = useMemo(
    () => contactList.filter((contact) => contact.isFavourite && !contact.isBlocked),
    [contactList],
  );
  const capsuleList = useMemo(() => (capsules.data ?? []).slice(0, 3), [capsules.data]);

  // The mic's remembered target: last contacted person still in the Circle,
  // else the top favourite. One tap on the mic goes straight there.
  const defaultTarget = useMemo<Contact | null>(() => {
    if (lastTargetUserId) {
      const remembered = contactList.find(
        (contact) =>
          !contact.isBlocked && (contact.userId === lastTargetUserId || contact.id === lastTargetUserId),
      );
      if (remembered) return remembered;
    }
    return favourites[0] ?? null;
  }, [contactList, favourites, lastTargetUserId]);

  const availability = me.data?.availability ?? 'hidden';
  const listening = availability === 'available';

  const reloadAll = (): void => {
    me.reload();
    contacts.reload();
    capsules.reload();
  };

  const toggleAvailability = async (): Promise<void> => {
    const next = availability === 'available' ? 'hidden' : 'available';
    setBusy(true);
    setNotice(null);
    try {
      await updateMe({ availability: next });
      me.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const quickCall = async (contact: Contact): Promise<void> => {
    if (!isEnabled('FEATURE_CALLS')) {
      setNotice(unavailableMessage('FEATURE_CALLS', 'Calls'));
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const call = await startCall({ calleeId: contact.userId });
      setSheetFor(null);
      router.push(`/call/${call.id}`);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const quickDrop = (contact: Contact): void => {
    setSheetFor(null);
    setLastTargetUserId(contact.userId);
    void rememberLastTarget(contact.userId);
    router.push(`/conversation/${contact.id}?record=1`);
  };

  const tapMic = (): void => {
    if (defaultTarget) quickDrop(defaultTarget);
    else setSheetFor('drop');
  };

  const tabBarHeight = theme.touch.minTarget + theme.spacing.md * 2;

  if (!fontsReady) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <WaveLoading />
      </View>
    );
  }

  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <LoadingBlock rows={4} />
      </View>
    );
  }

  if (offline) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <ErrorState offline message="You are offline. HUSSH cannot load your home screen." onRetry={reloadAll} />
      </View>
    );
  }

  if (failure) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <ErrorState message={failure} onRetry={reloadAll} />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + theme.spacing.xl,
            paddingBottom: tabBarHeight + theme.spacing.xl,
            gap: theme.spacing.section,
          },
        ]}
      >
        {/* Top bar: wordmark, availability pill, profile */}
        <View style={[styles.topBar, { marginTop: theme.spacing.sm }]}>
          <View style={[styles.topBarLeft, { gap: theme.spacing.sm }]}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
            >
              hushh
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={listening ? 'availability: listening. tap to go hidden' : 'availability: hidden. tap to start listening'}
              accessibilityState={{ busy, checked: listening }}
              onPress={() => {
                void toggleAvailability();
              }}
              style={[
                styles.pill,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.outlineVariant,
                  borderRadius: theme.radius.full,
                  paddingHorizontal: theme.spacing.sm,
                  paddingVertical: theme.spacing.xs,
                  gap: theme.spacing.xs,
                  opacity: busy ? 0.6 : 1,
                },
              ]}
            >
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: theme.radius.full,
                  backgroundColor: listening ? theme.colors.success : theme.colors.outline,
                }}
              />
              <Text
                allowFontScaling
                style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}
              >
                {listening ? 'Listening' : 'Hidden'}
              </Text>
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="profile and security"
            onPress={() => router.push('/security')}
            style={[
              styles.avatarRing,
              {
                borderColor: theme.colors.primary,
                borderRadius: theme.radius.full,
                borderWidth: 2,
              },
            ]}
          >
            <ContactAvatar displayName={me.data?.displayName ?? 'HUSSH'} size={36} />
          </Pressable>
        </View>

        {/* Main tactile voice instrument */}
        <View
          style={[
            styles.instrument,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.radius['2xl'],
              padding: theme.spacing.xl,
              gap: theme.spacing.lg,
            },
          ]}
        >
          <View style={styles.instrumentTop}>
            <Text
              allowFontScaling
              style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}
            >
              {greeting()}, {me.data?.displayName ?? 'HUSSH'}
            </Text>
            <View style={[styles.privateTag, { gap: theme.spacing.xs }]}>
              <Icon name="lock" color={theme.colors.success} size={14} />
              <Text
                allowFontScaling
                style={{ ...theme.typography['mono-sm'], color: theme.colors.success }}
              >
                Private
              </Text>
            </View>
          </View>

          <View style={[styles.wave, { gap: 6 }]}>
            {INSTRUMENT_BARS.map((bar, index) => (
              <View
                key={index}
                style={{
                  width: 4,
                  height: bar.height,
                  borderRadius: theme.radius.full,
                  backgroundColor:
                    bar.tone === 'primary'
                      ? theme.colors.primary
                      : bar.tone === 'secondary'
                        ? theme.colors.secondary
                        : theme.colors.outlineVariant,
                }}
              />
            ))}
          </View>

          <View style={styles.micWrap}>
            <View
              style={[
                styles.micRing,
                { borderColor: theme.colors.primary, opacity: 0.25 },
              ]}
            />
            <VoiceButton
              accessibilityLabel={
                defaultTarget ? `drop to ${defaultTarget.displayName}` : 'tap to choose who gets a drop'
              }
              onPress={tapMic}
            >
              <Icon name="mic" color={theme.colors.onPrimary} size={32} />
            </VoiceButton>
          </View>

          <View style={[styles.micCopy, { gap: theme.spacing.xs }]}>
            <Text
              allowFontScaling
              style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
            >
              {defaultTarget ? `Drop to ${defaultTarget.displayName}` : 'Tap to Drop a voice'}
            </Text>
            <Text
              allowFontScaling
              style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
            >
              Hold for Walkie · 2–10s for Ping
            </Text>
            {defaultTarget ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="choose a different person for this drop"
                onPress={() => setSheetFor('drop')}
                style={styles.changeTarget}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                  change
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={[styles.quickRow, { gap: theme.spacing.sm, paddingTop: theme.spacing.xs }]}>
            <QuickPill
              label="Call"
              icon="phone"
              tint={theme.colors.primary}
              onPress={() => {
                if (!isEnabled('FEATURE_CALLS')) {
                  setNotice(unavailableMessage('FEATURE_CALLS', 'Calls'));
                  return;
                }
                setSheetFor('call');
              }}
            />
            <QuickPill
              label="Ping"
              icon="bolt"
              tint={theme.colors.primary}
              onPress={() => {
                if (!isEnabled('FEATURE_PINGS')) {
                  setNotice(unavailableMessage('FEATURE_PINGS', 'Pings'));
                  return;
                }
                router.push('/pings');
              }}
            />
            <QuickPill
              label="Walkie"
              icon="radio"
              tint={theme.colors.secondary}
              onPress={() => {
                if (!isEnabled('FEATURE_WALKIE')) {
                  setNotice(unavailableMessage('FEATURE_WALKIE', 'Walkie'));
                  return;
                }
                router.push('/walkie');
              }}
            />
          </View>
        </View>

        {/* Circle favourites */}
        <View style={[styles.section, { gap: theme.spacing.md }]}>
          <View style={styles.sectionHead}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
            >
              Your Circle
            </Text>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="see all circle contacts"
              onPress={() => router.push('/(main)/circle')}
            >
              <Text
                allowFontScaling
                style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}
              >
                See all
              </Text>
            </Pressable>
          </View>
          {favourites.length === 0 ? (
            <EmptyState
              title="no favourites"
              message="Mark a contact as a favourite from their contact card to pin them here."
              actionLabel="open circle"
              onAction={() => router.push('/(main)/circle')}
            />
          ) : (
            <View style={[styles.circleGrid, { gap: theme.spacing.md }]}>
              {favourites.slice(0, 8).map((contact) => (
                <Pressable
                  key={contact.id}
                  accessibilityRole="button"
                  accessibilityLabel={`open conversation with ${contact.displayName}`}
                  onPress={() => {
                    setLastTargetUserId(contact.userId);
                    void rememberLastTarget(contact.userId);
                    router.push(`/conversation/${contact.id}`);
                  }}
                  style={[styles.circleItem, { gap: theme.spacing.xs }]}
                >
                  <View
                    style={[
                      styles.circleRing,
                      {
                        borderColor: contact.verified
                          ? theme.colors.primary
                          : contact.availability === 'available'
                            ? theme.colors.success
                            : theme.colors.secondary,
                        borderRadius: (56 + 8) / 2,
                      },
                    ]}
                  >
                    <ContactAvatar
                      displayName={contact.displayName}
                      avatarUrl={contact.avatarUrl}
                      size={56}
                      availability="hidden"
                    />
                  </View>
                  <Text
                    allowFontScaling
                    numberOfLines={1}
                    style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}
                  >
                    {contact.displayName}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {/* Recent Drops */}
        <View style={[styles.section, { gap: theme.spacing.md }]}>
          <View style={styles.sectionHead}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
            >
              Recent Drops
            </Text>
            <Text
              allowFontScaling
              style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
            >
              {recent.length} recent
            </Text>
          </View>

          {recent.length === 0 ? (
            <EmptyState
              title="no conversations yet"
              message="Add a contact with a QR code or a username, then send your first Drop."
              actionLabel="scan a QR code"
              onAction={() => router.push('/scan')}
              secondaryActionLabel="show your invite QR"
              onSecondaryAction={() => router.push('/qr')}
            />
          ) : (
            recent.map((contact) => (
              <View
                key={contact.id}
                style={[
                  styles.dropCard,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.outlineVariant,
                    borderRadius: theme.radius.xl,
                    padding: theme.spacing.lg,
                    gap: theme.spacing.md,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`open conversation with ${contact.displayName}`}
                  onPress={() => router.push(`/conversation/${contact.id}`)}
                  style={[styles.dropHead, { gap: theme.spacing.md }]}
                >
                  <ContactAvatar
                    displayName={contact.displayName}
                    avatarUrl={contact.avatarUrl}
                    size={40}
                    availability={contact.availability === 'available' ? 'available' : 'offline'}
                  />
                  <View style={[styles.dropHeadText, { gap: 2 }]}>
                    <Text
                      allowFontScaling
                      numberOfLines={1}
                      style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
                    >
                      {contact.displayName}
                    </Text>
                    <Text
                      allowFontScaling
                      numberOfLines={1}
                      style={{
                        ...theme.typography['mono-sm'],
                        color: contact.fingerprintChanged
                          ? theme.colors.error
                          : theme.colors.onSurfaceVariant,
                      }}
                    >
                      {contact.fingerprintChanged
                        ? 'identity changed — verify again'
                        : (relativeTime(contact.lastContactAt) ?? `@${contact.username}`)}
                    </Text>
                  </View>
                  <EncryptedBadge verified={contact.verified} />
                </Pressable>

                <View
                  style={[
                    styles.dropPlayer,
                    {
                      backgroundColor: theme.colors.surfaceElevated,
                      borderRadius: theme.radius.lg,
                      padding: theme.spacing.md,
                      gap: theme.spacing.md,
                    },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`play the latest drop from ${contact.displayName}`}
                    onPress={() => router.push(`/conversation/${contact.id}`)}
                    style={[
                      styles.playButton,
                      {
                        backgroundColor: theme.colors.primary,
                        borderRadius: theme.radius.full,
                      },
                    ]}
                  >
                    <Icon name="play" color={theme.colors.onPrimary} size={20} />
                  </Pressable>
                  <View style={[styles.dropWave, { gap: 6 }]}>
                    {DROP_BARS.map((height, index) => (
                      <View
                        key={index}
                        style={{
                          width: 4,
                          height,
                          borderRadius: theme.radius.full,
                          backgroundColor: index < 4 ? theme.colors.primary : theme.colors.outline,
                        }}
                      />
                    ))}
                  </View>
                  <Text
                    allowFontScaling
                    style={{ ...theme.typography['mono-md'], color: theme.colors.onSurface }}
                  >
                    {relativeTime(contact.lastContactAt) ?? '—'}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Upcoming capsules */}
        <View style={[styles.section, { gap: theme.spacing.md }]}>
          <View style={styles.sectionHead}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
            >
              Upcoming Capsule
            </Text>
            <Text
              allowFontScaling
              style={{ ...theme.typography['mono-sm'], color: theme.colors.secondary }}
            >
              {capsuleList.length > 0 ? deliveryLabel(capsuleList[0]?.deliverAt ?? '') : 'none'}
            </Text>
          </View>

          {capsuleList.length === 0 ? (
            <EmptyState
              title="no capsules"
              message="Capsules let you schedule a Drop to arrive at an exact moment."
              actionLabel="open capsules"
              onAction={() => router.push('/capsules')}
            />
          ) : (
            capsuleList.map((capsule) => (
              <Pressable
                key={capsule.id}
                accessibilityRole="button"
                accessibilityLabel={`capsule for ${capsule.note ?? 'a contact'}, status ${capsule.status}`}
                onPress={() => router.push('/capsules')}
                style={[
                  styles.capsuleCard,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.outlineVariant,
                    borderRadius: theme.radius.xl,
                    padding: theme.spacing.lg,
                    gap: theme.spacing.md,
                  },
                ]}
              >
                <View style={[styles.capsuleRow, { gap: theme.spacing.md }]}>
                  <View
                    style={[
                      styles.capsuleGlyph,
                      { backgroundColor: theme.colors.surfaceElevated, borderRadius: theme.radius.full },
                    ]}
                  >
                    <Icon name="calendar" color={theme.colors.secondary} size={20} />
                  </View>
                  <View style={[styles.dropHeadText, { gap: 2 }]}>
                    <Text
                      allowFontScaling
                      numberOfLines={1}
                      style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
                    >
                      {capsule.note ?? 'Scheduled Drop'}
                    </Text>
                    <Text
                      allowFontScaling
                      numberOfLines={1}
                      style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                    >
                      {capsule.status} · delivers {deliveryLabel(capsule.deliverAt)} · {capsule.timezone}
                    </Text>
                  </View>
                  <EncryptedBadge verified />
                </View>
              </Pressable>
            ))
          )}
        </View>

        <NoticeBanner text={notice ?? ''} />

        {(outbox.data ?? 0) > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="retry sending queued drops"
            onPress={() => {
              void flushOutbox().then(() => outbox.reload());
            }}
            style={[
              styles.outbox,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.radius.xl,
                padding: theme.spacing.lg,
                gap: theme.spacing.xs,
              },
            ]}
          >
            <Text
              allowFontScaling
              style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}
            >
              {outbox.data} drop{outbox.data === 1 ? '' : 's'} waiting to send
            </Text>
            <Text
              allowFontScaling
              style={{ ...theme.typography['mono-sm'], color: theme.colors.secondary }}
            >
              tap to retry
            </Text>
          </Pressable>
        ) : null}

        <WidgetPreview kind="favourites" unread={(outbox.data ?? 0) > 0} />
      </ScrollView>

      <BottomSheet
        visible={sheetFor !== null}
        title={sheetFor === 'call' ? 'call who?' : 'send a drop to'}
        onClose={() => setSheetFor(null)}
      >
        {contactList.filter((contact) => !contact.isBlocked).length === 0 ? (
          <Text
            allowFontScaling
            style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
          >
            You have no contacts yet. Scan someone's invite QR to add them.
          </Text>
        ) : (
          contactList
            .filter((contact) => !contact.isBlocked)
            .map((contact) => (
              <Pressable
                key={contact.id}
                accessibilityRole="button"
                accessibilityLabel={`${contact.displayName}${contact.verified ? ', verified' : ''}`}
                disabled={busy}
                onPress={() => {
                  if (sheetFor === 'call') void quickCall(contact);
                  else quickDrop(contact);
                }}
                style={[
                  styles.sheetRow,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.outlineVariant,
                    borderRadius: theme.radius.lg,
                    padding: theme.spacing.md,
                    gap: theme.spacing.md,
                  },
                ]}
              >
                <ContactAvatar displayName={contact.displayName} size={40} verified={contact.verified} />
                <Text
                  allowFontScaling
                  numberOfLines={1}
                  style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface, flex: 1 }}
                >
                  {contact.displayName}
                </Text>
                <Text
                  allowFontScaling
                  style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                >
                  @{contact.username}
                </Text>
              </Pressable>
            ))
        )}
      </BottomSheet>
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Local controls
 * ------------------------------------------------------------------ */

function usePressScale(pressed: boolean): Animated.Value {
  const theme = useTheme();
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(scale, {
      toValue: pressed ? theme.tapScale : 1,
      duration: theme.motion.tapFeedback.duration,
      easing: Easing.bezier(0.2, 0, 0, 1),
      useNativeDriver: true,
    }).start();
  }, [pressed, scale, theme]);
  return scale;
}

/** Voice instrument record target: an 80px Cobalt pill with a spring ring. */
function VoiceButton({
  children,
  accessibilityLabel,
  onPress,
}: {
  children: React.ReactNode;
  accessibilityLabel: string;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const [pressed, setPressed] = useState(false);
  const scale = usePressScale(pressed);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
    >
      <Animated.View
        style={[
          styles.micButton,
          {
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radius.full,
            transform: [{ scale }],
          },
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

/** Quick action pill: surfaceElevated track, label-sm, icon tinted. */
function QuickPill({
  label,
  icon,
  tint,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  tint: string;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const [pressed, setPressed] = useState(false);
  const scale = usePressScale(pressed);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={styles.quickPill}
    >
      <Animated.View
        style={[
          styles.quickFace,
          {
            backgroundColor: theme.colors.surfaceElevated,
            borderRadius: theme.radius.full,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
            gap: theme.spacing.xs,
            transform: [{ scale }],
          },
        ]}
      >
        <Icon name={icon} color={tint} size={18} />
        <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ *
 * Copy helpers — real data only, never an invented number
 * ------------------------------------------------------------------ */

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Morning';
  if (hour < 18) return 'Afternoon';
  return 'Evening';
}

function relativeTime(iso: string | null): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString();
}

function deliveryLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unscheduled';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBarLeft: { flexDirection: 'row', alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  avatarRing: { padding: 2, alignItems: 'center', justifyContent: 'center' },
  instrument: { alignItems: 'center', borderWidth: 1 },
  instrumentTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
  },
  privateTag: { flexDirection: 'row', alignItems: 'center' },
  wave: { flexDirection: 'row', alignItems: 'center', height: 40 },
  micWrap: { alignItems: 'center', justifyContent: 'center' },
  micRing: { position: 'absolute', width: 96, height: 96, borderRadius: 9999, borderWidth: 2 },
  micButton: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center' },
  micCopy: { alignItems: 'center' },
  changeTarget: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8 },
  quickRow: { flexDirection: 'row', alignSelf: 'stretch' },
  quickPill: { flex: 1 },
  quickFace: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  section: {},
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  circleGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  circleItem: { flex: 1, alignItems: 'center' },
  circleRing: { borderWidth: 2, padding: 2 },
  dropCard: { borderWidth: 1 },
  dropHead: { flexDirection: 'row', alignItems: 'center' },
  dropHeadText: { flex: 1 },
  dropPlayer: { flexDirection: 'row', alignItems: 'center' },
  playButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  dropWave: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 28 },
  capsuleCard: { borderWidth: 1 },
  capsuleRow: { flexDirection: 'row', alignItems: 'center' },
  capsuleGlyph: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  outbox: { borderWidth: 1 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
});