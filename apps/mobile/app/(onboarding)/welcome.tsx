/**
 * Welcome: the wordmark, the availability pill and the hero bento that explain
 * what HUSSH is in one glance, plus the privacy promise on the same screen
 * (Welcome + Privacy merged). No account is created and no permission is
 * requested here — the footer actions hand off to account creation and sign-in.
 *
 * Visual reference: docs/design/stitch/a._onboarding_welcome/code.html
 * (Tactile Bento: Sandstone ground, Paper White bento cards, Cobalt accent).
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { WaveLoading } from '~/components/WaveLoading';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '~/design';
import { EncryptedBadge } from '~/components';
import { useFontsReady, useTheme } from '~/theme';
import { stateOf } from '@hushh/config';
import { unavailableMessage } from '../_layout';

/** Hero photograph from the Stitch welcome concept. */
const HERO_PHOTO_URI =
  'https://lh3.googleusercontent.com/aida/ALJJyrCBTSGXFEsw2hQ5zQXeL0Nweu5ln2uZq2aJs2e2JXmP4lVR2KuIcgikNLoOsq9KuYqeqnho8LZQn37xoaUzu-BpQT_LC0Vb7g4KKEN0i8LAjYVMlUmJ8WEklNB6-ulsqiy8rji3zjgYKmemxKp27zO3M786HDFT1LqZRTSaUFDSSKziKGdDS6t9F0wJqG_ssZ2f_1T9hKuF_MNSGQDEn9c35hZL6vV__y4dHrSySxQfsvxfYZbSfYsnHpiOBexi18sB';

/** Waveform bars used as the honest fallback when the hero photo cannot load. */
const FALLBACK_BARS = [12, 20, 32, 16, 40, 24, 16, 12] as const;

/** The privacy promise, folded into Welcome (was its own STEP 2 screen). */
const PROMISES: readonly string[] = [
  'Audio is encrypted on this device before it is uploaded. The server moves opaque bytes only.',
  'No address book, contact name, transcript or message content is ever sent in a push notification.',
  'Drops expire. Expired audio objects and their metadata are deleted.',
  'Your private keys stay in the platform keystore and never leave the device.',
];

export default function WelcomeRoute(): React.ReactElement {
  const theme = useTheme();
  const fontsReady = useFontsReady();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [photoFailed, setPhotoFailed] = useState(false);

  if (!fontsReady) {
    // Text must never flash in a fallback font: paint the ground and wait.
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <WaveLoading />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.wrap, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={{
        paddingTop: insets.top + theme.spacing['3xl'],
        paddingBottom: insets.bottom + theme.spacing['3xl'],
        paddingHorizontal: theme.spacing.pageMargin,
        justifyContent: 'space-between',
        gap: theme.spacing.xl,
        flexGrow: 1,
      }}
    >
      {/* Top header: wordmark + availability pill */}
      <View style={styles.header}>
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
        >
          hushh
        </Text>
        <View
          style={[
            styles.pill,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.radius.full,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.xs,
            },
          ]}
        >
          <Text
            allowFontScaling
            style={{ ...theme.typography['mono-sm'], color: theme.colors.primary }}
          >
            VOICE OS
          </Text>
        </View>
      </View>

      {/* Asymmetric hero bento: photo + widget preview + encrypted strip */}
      <View style={[styles.hero, { gap: theme.spacing.md }]}>
        <View style={[styles.heroRow, { gap: theme.spacing.md }]}>
          <View
            style={[
              styles.photo,
              {
                backgroundColor: theme.colors.surfaceElevated,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.radius.xl,
              },
            ]}
          >
            {photoFailed ? (
              <View style={[styles.photoFallback, { gap: 6 }]}>
                {FALLBACK_BARS.map((height, index) => (
                  <View
                    key={index}
                    style={{
                      width: 4,
                      height,
                      borderRadius: theme.radius.full,
                      backgroundColor: index % 3 === 0 ? theme.colors.outlineVariant : theme.colors.primary,
                    }}
                  />
                ))}
              </View>
            ) : (
              <Image
                source={{ uri: HERO_PHOTO_URI }}
                accessibilityLabel="Minimalist pocket audio device"
                resizeMode="cover"
                onError={() => setPhotoFailed(true)}
                style={styles.photoImage}
              />
            )}
          </View>

          <View
            style={[
              styles.heroCell,
              { backgroundColor: theme.colors.primary, borderRadius: theme.radius.xl },
            ]}
          >
            <View style={styles.widgetTop}>
              <Text
                allowFontScaling
                style={{ ...theme.typography['mono-sm'], color: theme.colors.onPrimary }}
              >
                WIDGET
              </Text>
              <Icon name="widget" color={theme.colors.onPrimary} size={18} />
            </View>
            <View style={[styles.widgetBottom, { gap: theme.spacing.xs }]}>
              <Text
                allowFontScaling
                style={{ ...theme.typography['title-md'], color: theme.colors.onPrimary }}
              >
                1-Tap Play
              </Text>
              <Text
                allowFontScaling
                style={{
                  ...theme.typography['label-sm'],
                  color: theme.colors.onPrimary,
                  opacity: 0.9,
                }}
              >
                Right from Android home
              </Text>
            </View>
          </View>
        </View>

        <View
          style={[
            styles.strip,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.radius.xl,
              padding: theme.spacing.lg,
              gap: theme.spacing.md,
            },
          ]}
        >
          <View style={[styles.stripText, { gap: theme.spacing.md }]}>
            <View
              style={[
                styles.stripGlyph,
                {
                  backgroundColor: theme.colors.surfaceElevated,
                  borderRadius: theme.radius.full,
                },
              ]}
            >
              <Icon name="play" color={theme.colors.primary} size={20} />
            </View>
            <View style={[styles.stripCopy, { gap: theme.spacing.xs }]}>
              <Text
                allowFontScaling
                style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}
              >
                Encrypted Drops & Walkie
              </Text>
              <Text
                allowFontScaling
                style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
              >
                Trust Checked · Zero noise
              </Text>
            </View>
          </View>
          <Icon name="shield-check" color={theme.colors.primary} size={22} />
        </View>
      </View>

      {/* Headline + docked CTA copy */}
      <View style={[styles.headline, { gap: theme.spacing.md }]}>
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography['display-lg-mobile'], color: theme.colors.onBackground }}
        >
          Your voice, right on your home screen.
        </Text>
        <Text
          allowFontScaling
          style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
        >
          Skip the chat clutter. Send private Drops, instant Pings, and timed Capsules in seconds.
        </Text>
      </View>

      {/* Privacy promise (merged from the old standalone privacy screen). */}
      <View style={{ gap: theme.spacing.md }}>
        <View style={{ gap: theme.spacing.xs }}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
          >
            What HUSSH promises
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
            Four promises. No fine print, and no phone number required.
          </Text>
        </View>
        {PROMISES.map((promise) => (
          <View
            key={promise}
            style={[
              styles.promise,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.radius.xl,
                padding: theme.spacing.lg,
                gap: theme.spacing.md,
              },
            ]}
          >
            <Icon name="check" color={theme.colors.primary} size={16} />
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurface, flex: 1 }}>
              {promise}
            </Text>
          </View>
        ))}
        <View style={[styles.badgeRow, { gap: theme.spacing.md }]}>
          <EncryptedBadge verified={false} />
          <Text
            allowFontScaling
            style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, flex: 1 }}
          >
            identities are compared out-of-band in Trust Check
          </Text>
        </View>
      </View>

      <View style={[styles.footer, { gap: theme.spacing.sm }]}>
        <PillButton
          label="Create your HUSSH"
          accessibilityHint="creates your account, then your voice handle"
          onPress={() => router.push('/(onboarding)/create-account')}
        />
        <TextButton label="Sign in" onPress={() => router.push('/(onboarding)/sign-in')} />
        <Text
          allowFontScaling
          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
        >
          {unavailableMessage('FEATURE_TRANSCRIPTION', 'Transcript search')}
        </Text>
        <Text
          allowFontScaling
          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
        >
          Widgets rollout: {stateOf('FEATURE_WIDGETS')} · Calls rollout: {stateOf('FEATURE_CALLS')}
        </Text>
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ *
 * Onboarding chrome shared by the screens that follow this one
 * (identity, sign-in, create-account) — the same pattern the root
 * layout already uses for its shared route helpers.
 * ------------------------------------------------------------------ */

/** Back circle + step counter + spacer, exactly as the Stitch step headers. */
export function OnboardingHeader({
  step,
  onBack,
}: {
  step: string;
  onBack: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="go back"
        onPress={onBack}
        style={[
          styles.back,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.outlineVariant,
            borderRadius: theme.radius.full,
          },
        ]}
      >
        <Icon name="chevron-left" color={theme.colors.onSurface} size={20} />
      </Pressable>
      <Text
        allowFontScaling
        style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
      >
        {step}
      </Text>
      <View style={styles.backSpacer} />
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Local tactile controls. The design system resolves press feedback in
 * tapFeedback (100ms) with a scale to tapScale, so the scale is animated
 * rather than snapped.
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

/** Full-width primary pill, exactly as the Stitch footer CTAs. */
export function PillButton({
  label,
  onPress,
  disabled = false,
  loading = false,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
}): React.ReactElement {
  const theme = useTheme();
  const [pressed, setPressed] = useState(false);
  const scale = usePressScale(pressed);
  const inactive = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={() => {
        if (!inactive) onPress();
      }}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={styles.button}
    >
      <Animated.View
        style={[
          styles.buttonFace,
          {
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radius.full,
            opacity: inactive ? 0.45 : 1,
            transform: [{ scale }],
          },
        ]}
      >
        <Text
          allowFontScaling
          numberOfLines={1}
          style={{ ...theme.typography['label-lg'], color: theme.colors.onPrimary }}
        >
          {loading ? 'working…' : label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/** Full-width quiet pill for the secondary action. */
export function TextButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const [pressed, setPressed] = useState(false);
  const scale = usePressScale(pressed);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={styles.button}
    >
      <Animated.View
        style={[
          styles.textFace,
          {
            borderRadius: theme.radius.full,
            opacity: disabled ? 0.45 : 1,
            transform: [{ scale }],
          },
        ]}
      >
        <Text
          allowFontScaling
          numberOfLines={1}
          style={{ ...theme.typography['label-lg'], color: theme.colors.onSurfaceVariant }}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: 40,
    height: 40,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backSpacer: { width: 40, height: 40 },
  pill: { borderWidth: 1 },
  hero: {},
  heroRow: { flexDirection: 'row' },
  heroCell: {
    flex: 1,
    aspectRatio: 1,
    borderWidth: 1,
    padding: 16,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  photo: {
    flex: 1,
    aspectRatio: 1,
    borderWidth: 1,
    overflow: 'hidden',
  },
  photoImage: { width: '100%', height: '100%' },
  photoFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  widgetTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  widgetBottom: {},
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
  },
  stripText: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  stripGlyph: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stripCopy: { flex: 1 },
  headline: {},
  promise: { flexDirection: 'row', alignItems: 'flex-start', borderWidth: 1 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  footer: {},
  button: { width: '100%' },
  buttonFace: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  textFace: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
});