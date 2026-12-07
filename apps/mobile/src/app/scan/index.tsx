import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useTheme } from '~/theme';
import { HushButton, PermissionScreen, ErrorState, EncryptedBadge } from '~/components';
import { useContactScan } from '~/hooks/useContactScan';

/**
 * Scan a contact's QR code. The payload is validated strictly; a changed
 * fingerprint surfaces a warning instead of silently accepting the contact.
 */
export default function ScanScreen(): React.ReactElement {
  const theme = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const { start, result, error, reset } = useContactScan();
  const [scanned, setScanned] = useState(false);

  if (!permission?.granted) {
    return (
      <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
        <PermissionScreen kind="camera" onRequest={() => void requestPermission()} blocked={permission?.canAskAgain === false} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
        <ErrorState message={error} onRetry={reset} />
      </View>
    );
  }

  if (result) {
    return (
      <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
        <EncryptedBadge verified={result.verified} />
        <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
          {result.displayName}
        </Text>
        <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          @{result.username} · {result.fingerprint.slice(0, 8)}…
        </Text>
        {result.fingerprintChanged ? (
          <Text style={{ ...theme.typography.body, color: theme.colors.danger }}>
            This contact's identity changed since you last verified it. Do not send a Drop until
            you confirm their fingerprint.
          </Text>
        ) : null}
        <HushButton
          label="open conversation"
          onPress={() => router.replace(`/conversation/${result.userId}`)}
          testID="scan-open"
        />
        <HushButton label="scan another" onPress={reset} variant="ghost" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          if (scanned) return;
          setScanned(true);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          void start(data);
        }}
      />
      <View style={styles.hint}>
        <Text style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          point at a HUSHH QR code
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  hint: {
    position: 'absolute',
    bottom: 48,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
});