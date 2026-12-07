import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import QRCode from 'qrcode';
import { SvgXml } from 'react-native-svg';
import { useTheme } from '~/theme';
import { HushButton, EmptyState, ErrorState, EncryptedBadge } from '~/components';
import { useInviteQr } from '~/hooks/useInviteQr';

/**
 * My QR. Contains only public identity material — no keys, no audio, no tokens.
 */
export default function QrScreen(): React.ReactElement {
  const theme = useTheme();
  const { payload, fingerprint, status, error, share } = useInviteQr();
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!payload) {
      setSvg(null);
      return;
    }
    void QRCode.toString(payload, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 1,
      color: { dark: '#F5F5F0', light: '#171A21' },
    })
      .then((markup: string) => {
        if (active) setSvg(markup);
      })
      .catch(() => {
        if (active) setSvg(null);
      });
    return () => {
      active = false;
    };
  }, [payload]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        my QR code
      </Text>
      <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        Let a contact scan this to add you securely. It carries your public identity only.
      </Text>

      {status === 'pending' ? (
        <View style={[styles.qrBox, { borderColor: theme.colors.border }]}>
          <View style={{ width: 220, height: 220 }} />
        </View>
      ) : error ? (
        <ErrorState message="we could not build your invite code." onRetry={() => undefined} />
      ) : (
        <View style={[styles.qrBox, { borderColor: theme.colors.border }]}>
          {svg ? <SvgXml xml={svg} width={220} height={220} /> : null}
        </View>
      )}

      <EncryptedBadge verified />
      {fingerprint ? (
        <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {fingerprint.replace(/(.{8})/g, '$1 ').trim()}
        </Text>
      ) : null}

      <HushButton label="share my link" onPress={() => void share()} variant="ghost" testID="qr-share" />
      <HushButton label="scan a contact" onPress={() => router.push('/scan')} />
      <EmptyState
        title="verify in person"
        message="If you both scan each other's codes you can compare fingerprints without a server."
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10, alignItems: 'center' },
  qrBox: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});