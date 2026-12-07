/**
 * Trust Check scanner. Real expo-camera barcode scanning with QR only. A scanned
 * payload is parsed against the shared contract, and if the fingerprint differs
 * from the one already stored for that contact the screen says "identity
 * changed" instead of silently accepting it.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ContactAvatar,
  EmptyState,
  ErrorState,
  PermissionScreen,
  HushButton,
} from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, routeParam } from '../_layout';
import { requestContact, verifyContact, listContacts } from '~/services/contacts';
import { errorMessage } from '~/services/api-client';
import { useResource } from '../_layout';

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

  useEffect(() => {
    if (!permission?.granted) return;
  }, [permission?.granted]);

  const handleScan = (event: { data: string }): void => {
    if (scanned) return;
    setScanned(true);
    const payload = parsePayload(event.data);
    if (!payload) {
      setOutcome({ state: 'error', message: 'That QR code is not a HUSHH identity payload.' });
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
          await verifyContact(contact.id, { fingerprint: scannedFingerprint, scannedQr: event.data });
          contacts.reload();
          setOutcome({ state: 'verified', message: 'Identity verified against the scanned QR.', displayName: contact.displayName, fingerprint: scannedFingerprint });
        } else {
          await requestContact({ qrPayload: event.data });
          contacts.reload();
          setOutcome({ state: 'added', message: 'Contact request sent from the scanned QR.', displayName: scannedName, fingerprint: scannedFingerprint });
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
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <LoadingBlock rows={2} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <PermissionScreen
          kind="camera"
          blocked={!permission.canAskAgain}
          onRequest={() => {
            void requestPermission();
          }}
          onSkip={() => router.back()}
        />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        trust check
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        Point the camera at someone's HUSHH invite QR. The camera is only used here.
      </Text>

      <View style={[styles.viewfinder, { borderColor: outcome.state === 'changed' ? theme.colors.danger : theme.colors.border }]}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleScan}
        />
      </View>

      <NoticeBanner
        text={outcome.message}
        tone={outcome.state === 'changed' || outcome.state === 'error' ? 'warn' : 'info'}
      />

      {busy || outcome.state === 'verifying' ? <LoadingBlock rows={1} /> : null}

      {outcome.state === 'verified' || outcome.state === 'added' ? (
        <View style={[styles.panel, { borderColor: theme.colors.accent, backgroundColor: theme.colors.surface }]}>
          <ContactAvatar displayName={outcome.displayName ?? 'unknown'} size={44} verified />
          <View style={styles.panelText}>
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
              {outcome.displayName ?? 'unknown'}
            </Text>
            <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              {outcome.fingerprint ?? ''}
            </Text>
          </View>
        </View>
      ) : null}

      {outcome.state === 'changed' ? (
        <View style={[styles.panel, { borderColor: theme.colors.danger, backgroundColor: theme.colors.surface }]}>
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.danger }}>
            identity changed
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            {outcome.displayName ?? 'This contact'} now presents {outcome.fingerprint ?? 'a different fingerprint'}. Do not
            send anything until you have confirmed this in person.
          </Text>
        </View>
      ) : null}

      {outcome.state === 'idle' ? (
        <EmptyState
          title="waiting for a QR code"
          message="Nothing has been scanned yet. Only QR payloads are read; nothing else is captured."
        />
      ) : null}

      <View style={styles.actions}>
        <HushButton
          label="scan again"
          variant="secondary"
          onPress={() => {
            setScanned(false);
            setOutcome({ state: 'idle', message: '' });
          }}
        />
        <HushButton label="done" onPress={() => router.back()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  viewfinder: { borderWidth: 1, borderRadius: 24, overflow: 'hidden', height: 280 },
  panel: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 20, padding: 14 },
  panelText: { flex: 1, gap: 2 },
  actions: { flexDirection: 'row', gap: 12 },
});