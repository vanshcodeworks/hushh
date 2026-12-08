/**
 * Invite QR. Builds a real `QrInvitePayload` from your own identity, encodes it
 * with the `qrcode` package and renders the module matrix with react-native-svg.
 * The payload is shown as text too, so it can be read out loud.
 *
 * Visual system: "Tactile Bento" — see docs/design/stitch/hushh_design_system.md.
 */
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Rect } from 'react-native-svg';
import { stateOf } from '@hushh/config';
import type { QrInvitePayload } from '@hushh/contracts';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, type Theme } from '~/theme';
import { useResource } from '../_layout';
import { getMe } from '~/services/auth';
import { isCryptoAvailable } from '../_layout';

/**
 * `qrcode`'s package entry points at the Node-only PNG renderer (`fs`, `pngjs`),
 * which Metro cannot resolve on Android or iOS, so the pure-JS encoder is
 * imported directly. @types/qrcode only declares the root module, hence the
 * suppression with a locally typed result.
 */
// @ts-expect-error -- runtime-only deep import of the pure-JS QR encoder.
import { create as createQrCode } from 'qrcode/lib/core/qrcode';

interface QrMatrix {
  size: number;
  get(row: number, col: number): number;
}

interface QrRun {
  x: number;
  y: number;
  width: number;
}

function modulesToRuns(modules: QrMatrix): QrRun[] {
  const runs: QrRun[] = [];
  for (let row = 0; row < modules.size; row += 1) {
    let start = -1;
    for (let col = 0; col <= modules.size; col += 1) {
      const dark = col < modules.size ? modules.get(row, col) === 1 : false;
      if (dark && start === -1) start = col;
      else if (!dark && start !== -1) {
        runs.push({ x: start, y: row, width: col - start });
        start = -1;
      }
    }
  }
  return runs;
}

const QR_SIZE = 260;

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

function QrImage({ payload }: { payload: string }): React.ReactElement {
  const theme = useTheme();
  const symbol = useMemo(() => {
    try {
      return createQrCode(payload, { errorCorrectionLevel: 'M' }) as { modules: QrMatrix };
    } catch {
      return null;
    }
  }, [payload]);

  if (!symbol) {
    return (
      <StateCard
        tone="error"
        title="cannot encode"
        message="This payload is too long to encode as a QR code."
      />
    );
  }

  const cell = QR_SIZE / symbol.modules.size;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="your HUSSH invite QR code"
      style={{
        width: QR_SIZE + 32,
        height: QR_SIZE + 32,
        borderRadius: theme.radius.xl,
        borderWidth: 1,
        borderColor: theme.colors.outlineVariant,
        backgroundColor: theme.colors.surface,
        padding: 16,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width={QR_SIZE} height={QR_SIZE} viewBox={`0 0 ${QR_SIZE} ${QR_SIZE}`}>
        {modulesToRuns(symbol.modules).map((run) => (
          <Rect
            key={`${run.y}-${run.x}-${run.width}`}
            x={run.x * cell}
            y={run.y * cell}
            width={run.width * cell}
            height={cell}
            fill={theme.colors.onSurface}
          />
        ))}
      </Svg>
    </View>
  );
}

export default function QrRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const me = useResource(['me'], getMe);
  const cryptoReady = isCryptoAvailable();

  const notice = cryptoReady
    ? ''
    : 'Your identity keys are unavailable in this build, so the QR below still carries your stored identity fingerprint.';

  const payload: QrInvitePayload | null = useMemo(() => {
    const user = me.data;
    if (!user) return null;
    return {
      v: 1,
      kind: 'hushh-contact',
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      fingerprint: user.identityFingerprint,
      createdAt: user.createdAt,
    };
  }, [me.data]);

  const encoded = payload ? JSON.stringify(payload) : '';

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconCircle icon="chevron-left" label="back" tone="neutral" onPress={() => router.back()} />
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground, flex: 1 }}
        >
          Invite
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        <Banner text={notice} />

        {me.loading ? <Skeleton height={292} /> : null}
        {!me.loading && me.offline ? (
          <StateCard
            tone="error"
            title="offline"
            message="You are offline. Your invite QR cannot be built from the server profile."
            actionLabel="retry"
            onAction={me.reload}
          />
        ) : null}
        {!me.loading && !me.offline && me.error ? (
          <StateCard tone="error" title="profile unavailable" message={me.error} actionLabel="retry" onAction={me.reload} />
        ) : null}
        {!me.loading && !me.offline && !me.error && !payload ? (
          <StateCard
            title="no identity yet"
            message="Complete onboarding to create the identity this QR points at."
          />
        ) : null}

        {payload ? (
          <>
            <View style={styles.qrWrap}>
              <QrImage payload={encoded} />
            </View>
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              Let someone scan this in person. It carries only your username, display name and identity fingerprint —
              never a phone number and never your contacts.
            </Text>
            <View
              style={[
                styles.payloadBox,
                {
                  borderColor: theme.colors.outlineVariant,
                  backgroundColor: theme.colors.surfaceElevated,
                  borderRadius: theme.radius.md,
                  padding: theme.spacing.md,
                },
              ]}
            >
              <Text allowFontScaling selectable numberOfLines={4} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                {encoded}
              </Text>
            </View>
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
              widgets rollout: {stateOf('FEATURE_WIDGETS')} · calls rollout: {stateOf('FEATURE_CALLS')}
            </Text>
          </>
        ) : null}

        <Pill
          label="Scan a QR code"
          tone="primary"
          leading="qr"
          accessibilityLabel="scan someone else's QR code"
          onPress={() => router.push('/scan')}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 16, flexGrow: 1 },
  qrWrap: { alignItems: 'center' },
  payloadBox: {
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 16,
    padding: 12,
  },
});