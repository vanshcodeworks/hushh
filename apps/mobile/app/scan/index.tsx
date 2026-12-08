/**
 * Trust Check scanner. Real expo-camera barcode scanning with QR only. A scanned
 * payload is parsed against the shared contract, and if the fingerprint differs
 * from the one already stored for that contact the screen says "identity
 * changed" instead of silently accepting it.
 *
 * Visual system: "Tactile Bento" — see docs/design/stitch/hushh_design_system.md.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, type Theme } from '~/theme';
import { routeParam, useResource } from '../_layout';
import { requestContact, verifyContact, listContacts } from '~/services/contacts';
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
  style,
  children,
  haptic = 'light',
}: {
  onPress: () => void;
  disabled?: boolean;
  label: string;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  haptic?: 'light' | 'selection' | 'none';
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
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
  minHeight = 48,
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
      {leading ? <Icon name={leading} color={colors.foreground} size={18} /> : null}
      <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: colors.foreground }}>
        {label}
      </Text>
    </>
  );
  const style: StyleProp<ViewStyle> = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    minHeight,
    paddingHorizontal: theme.spacing.lg,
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

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

interface ScanOutcome {
  state: 'idle' | 'verifying' | 'verified' | 'changed' | 'added' | 'error';
  message: string;
  displayName?: string;
  fingerprint?: string;
}

function parsePayload(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export default function ScanRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams();
  const contactId = routeParam(params.contact);
  const [permission, requestPermission] = useCameraPermissions();
  const contacts = useResource(['contacts'], listContacts);

  const [outcome, setOutcome] = useState<ScanOutcome>({ state: 'idle', message: '' });
  const [scanned, setScanned] = useState(false);
  const [busy, setBusy] = useState(false);

  const known = useMemo(
    () => contacts.data?.find((contact) => contact.id === contactId || contact.userId === contactId),
    [contacts.data, contactId],
  );

  const handleScan = (event: { data: string }): void => {
    if (scanned) return;
    setScanned(true);
    const payload = parsePayload(event.data);
    if (!payload) {
      setOutcome({ state: 'error', message: 'That QR code is not a HUSSH identity payload.' });
      return;
    }
    const scannedUserId = typeof payload.userId === 'string' ? payload.userId : '';
    const scannedFingerprint = typeof payload.fingerprint === 'string' ? payload.fingerprint : '';
    const scannedName = typeof payload.displayName === 'string' ? payload.displayName : 'unknown';
    if (!scannedUserId || !scannedFingerprint) {
      setOutcome({ state: 'error', message: 'The payload is missing a user id or fingerprint.' });
      return;
    }

    const contact = known ?? contacts.data?.find((candidate) => candidate.userId === scannedUserId);
    if (contact && contact.userId === scannedUserId && contact.fingerprint && contact.fingerprint !== scannedFingerprint) {
      setOutcome({
        state: 'changed',
        message: 'Identity changed. This QR carries a different fingerprint from the one you verified for this contact.',
        displayName: contact.displayName,
        fingerprint: scannedFingerprint,
      });
      return;
    }

    setOutcome({
      state: 'verifying',
      message: 'Verifying the scanned identity with the server…',
      displayName: contact?.displayName ?? scannedName,
      fingerprint: scannedFingerprint,
    });

    void (async () => {
      setBusy(true);
      try {
        if (contact) {
          const result = await verifyContact(contact.userId, { fingerprint: scannedFingerprint, scannedQr: event.data });
          contacts.reload();
          if (!result.verified) {
            setOutcome({
              state: 'changed',
              message: 'Identity changed. The scanned fingerprint does not match the server identity for this contact.',
              displayName: contact.displayName,
              fingerprint: scannedFingerprint,
            });
            return;
          }
          setOutcome({
            state: 'verified',
            message: 'Identity verified against the scanned QR.',
            displayName: contact.displayName,
            fingerprint: scannedFingerprint,
          });
        } else {
          await requestContact({ qrPayload: event.data });
          contacts.reload();
          setOutcome({
            state: 'added',
            message: 'Contact request sent from the scanned QR.',
            displayName: scannedName,
            fingerprint: scannedFingerprint,
          });
        }
      } catch (cause) {
        setOutcome({ state: 'error', message: errorMessage(cause) });
      } finally {
        setBusy(false);
      }
    })();
  };

  if (!permission) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <Skeleton height={132} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <StateCard
          title="camera access needed"
          message={
            permission.canAskAgain
              ? 'HUSSH needs the camera to read an invite QR. The camera is only used here and nothing is recorded.'
              : 'Camera access is blocked in system settings. Open HUSSH settings to allow it; nothing else can grant it.'
          }
          actionLabel={permission.canAskAgain ? 'allow camera' : 'back'}
          onAction={() => {
            if (permission.canAskAgain) void requestPermission();
            else router.back();
          }}
        />
        <Pill label="not now" accessibilityLabel="skip camera access" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconCircle icon="chevron-left" label="back" tone="neutral" onPress={() => router.back()} />
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground, flex: 1 }}
        >
          Trust Check
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
          Point the camera at someone's HUSSH invite QR. The camera is only used here, and only QR payloads are read —
          nothing else is captured or stored.
        </Text>

        <View
          style={{
            borderWidth: 2,
            borderColor: outcome.state === 'changed' ? theme.colors.error : theme.colors.primary,
            borderRadius: theme.radius['2xl'],
            overflow: 'hidden',
            height: 300,
            backgroundColor: theme.colors.surfaceElevated,
          }}
        >
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={handleScan}
          />
        </View>

        <Banner
          text={outcome.message}
          tone={outcome.state === 'changed' || outcome.state === 'error' ? 'warn' : 'info'}
        />

        {busy || outcome.state === 'verifying' ? <Skeleton height={56} /> : null}

        {contacts.offline ? (
          <StateCard
            tone="error"
            title="offline"
            message="You are offline. A scanned identity cannot be verified with the server right now."
            actionLabel="retry"
            onAction={contacts.reload}
          />
        ) : null}
        {!contacts.offline && contacts.error ? (
          <StateCard tone="error" title="circle unavailable" message={contacts.error} actionLabel="retry" onAction={contacts.reload} />
        ) : null}

        {outcome.state === 'verified' || outcome.state === 'added' ? (
          <View
            style={{
              borderWidth: 1,
              borderColor: theme.colors.primary,
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.xl,
              padding: theme.spacing.lg,
              gap: theme.spacing.sm,
            }}
          >
            <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
              {outcome.displayName ?? 'unknown'}
            </Text>
            <Text
              allowFontScaling
              selectable
              style={{ ...theme.typography['mono-md'], color: theme.colors.primary }}
            >
              {outcome.fingerprint ?? ''}
            </Text>
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.success }}>
              {outcome.state === 'verified' ? 'identity verified' : 'contact request sent'}
            </Text>
          </View>
        ) : null}

        {outcome.state === 'changed' ? (
          <View
            style={{
              borderWidth: 1,
              borderColor: theme.colors.error,
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.xl,
              padding: theme.spacing.lg,
              gap: theme.spacing.sm,
            }}
          >
            <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.error }}>
              identity changed
            </Text>
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              {outcome.displayName ?? 'This contact'} now presents {outcome.fingerprint ?? 'a different fingerprint'}.
              Do not send anything until you have confirmed this in person.
            </Text>
            <Text allowFontScaling selectable style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
              {outcome.fingerprint ?? ''}
            </Text>
          </View>
        ) : null}

        {outcome.state === 'idle' ? (
          <StateCard
            title="waiting for a QR code"
            message="Nothing has been scanned yet. Only QR payloads are read; nothing else is captured."
          />
        ) : null}

        <View style={styles.actions}>
          <Pill
            label="Scan again"
            tone="neutral"
            accessibilityLabel="scan again"
            onPress={() => {
              setScanned(false);
              setOutcome({ state: 'idle', message: '' });
            }}
            flex
          />
          <Pill
            label="Done"
            tone="primary"
            leading="check"
            accessibilityLabel="done"
            onPress={() => router.back()}
            flex
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 16, flexGrow: 1 },
  actions: { flexDirection: 'row', gap: 12, paddingTop: 8 },
});