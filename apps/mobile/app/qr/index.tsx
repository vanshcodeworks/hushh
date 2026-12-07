/**
 * Invite QR. Builds a real `QrInvitePayload` from your own identity, encodes it
 * with the `qrcode` package and renders the module matrix with react-native-svg.
 * The payload is shown as text too, so it can be read out loud.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Svg, { Rect } from 'react-native-svg';
import { stateOf } from '@hushh/config';
import type { QrInvitePayload } from '@hushh/contracts';
import { EmptyState, ErrorState } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useResource } from '../_layout';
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
    return <ErrorState message="This payload is too long to encode as a QR code." />;
  }

  const cell = QR_SIZE / symbol.modules.size;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="your HUSHH invite QR code"
      style={[styles.qrFrame, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
    >
      <Svg width={QR_SIZE} height={QR_SIZE} viewBox={`0 0 ${QR_SIZE} ${QR_SIZE}`}>
        {modulesToRuns(symbol.modules).map((run) => (
          <Rect
            key={`${run.y}-${run.x}-${run.width}`}
            x={run.x * cell}
            y={run.y * cell}
            width={run.width * cell}
            height={cell}
            fill={theme.colors.textPrimary}
          />
        ))}
      </Svg>
    </View>
  );
}

export default function QrRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const me = useResource(['me'], getMe);
  const [notice, setNotice] = useState<string | null>(null);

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
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        invite
      </Text>

      <NoticeBanner
        text={
          notice ??
          (isCryptoAvailable()
            ? ''
            : 'Your identity keys are unavailable in this build, so the QR below still carries your stored identity fingerprint.')
        }
      />

      {me.loading ? <LoadingBlock rows={2} /> : null}
      {!me.loading && me.offline ? (
        <ErrorState offline message="You are offline. Your invite QR cannot be built from the server profile." onRetry={me.reload} />
      ) : null}
      {!me.loading && !me.offline && me.error ? <ErrorState message={me.error} onRetry={me.reload} /> : null}
      {!me.loading && !me.offline && !me.error && !payload ? (
        <EmptyState title="no identity yet" message="Complete onboarding to create the identity this QR points at." />
      ) : null}

      {payload ? (
        <>
          <View style={styles.qrWrap}>
            <QrImage payload={encoded} />
          </View>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary, textAlign: 'center' }}>
            Let someone scan this in person. It carries only your username, display name and identity fingerprint.
          </Text>
          <Text allowFontScaling selectable numberOfLines={4} style={[styles.payload, { borderColor: theme.colors.border, color: theme.colors.textSecondary }]}>
            {encoded}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            widgets rollout: {stateOf('FEATURE_WIDGETS')} · calls rollout: {stateOf('FEATURE_CALLS')}
          </Text>
        </>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="scan someone else's QR code"
        onPress={() => router.push('/scan/index')}
        style={[styles.action, { borderColor: theme.colors.accent }]}
      >
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
          scan a QR code
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  qrWrap: { alignItems: 'center' },
  qrFrame: { borderWidth: 1, borderRadius: 24, padding: 16 },
  payload: { borderWidth: 1, borderRadius: 16, padding: 12, fontSize: 11 },
  action: { borderWidth: 1, borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
});