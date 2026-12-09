import type { ExpoConfig } from 'expo/config';

const appEnv = process.env.EXPO_PUBLIC_APP_ENV ?? 'development';
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
const wsUrl = process.env.EXPO_PUBLIC_WS_URL ?? 'ws://localhost:3000';

const config = {
  name: 'HUSHH',
  slug: 'hushh',
  version: '0.1.0',
  orientation: 'portrait' as const,
  description: 'voice, not noise. Private, end-to-end encrypted voice communication.',
  owner: 'hushh',
  userInterfaceStyle: 'dark' as const,
  icon: './assets/icon.png',
  // `splash` is a client-config field; the ExpoConfig type only models the public subset.
  splash: {
    image: './assets/splash.png',
    resizeMode: 'contain',
    backgroundColor: '#0E1015',
  } as unknown as undefined,
  assetBundlePatterns: ['**/*'],
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'io.hushh.app',
    infoPlist: {
      NSCameraUsageDescription: 'HUSHH uses the camera only when you choose to scan a contact QR code.',
      NSMicrophoneUsageDescription: 'HUSHH uses the microphone only while you record a Drop, Ping or call.',
    },
  },
  android: {
    package: 'io.hushh.app',
    // Monotonic per build on Codemagic so Android accepts updates over the
    // previously installed release; local builds default to 1.
    versionCode: Number(process.env.ANDROID_VERSION_CODE ?? process.env.CI_BUILD_NUMBER ?? '1') || 1,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#0E1015',
    },
    permissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.VIBRATE',
      'android.permission.ACCESS_NETWORK_STATE',
    ],
    // Only permit cleartext for the local dev API. Production builds use HTTPS
    // via the nip.io hostname (Caddy + Let's Encrypt), so Android blocks plain HTTP.
    usesCleartextTraffic: appEnv === 'development',
    intentFilters: [
      {
        action: 'VIEW',
        category: ['BROWSABLE', 'DEFAULT'],
        data: { scheme: 'hushh' },
      },
    ],
  },
  plugins: [
    'expo-router',
    [
      'expo-camera',
      {
        cameraPermission: 'Allow HUSHH to scan a contact QR code.',
        microphonePermission: 'Allow HUSHH to use the microphone while you record.',
        recordAudioAndroid: true,
        barcodeScannerEnabled: true,
      },
    ],
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#3ED9C5',
        sounds: ['./assets/notification_sound.wav'],
      },
    ],
    [
      'expo-widgets',
      {
        enableAndroid: true,
        enablePushNotifications: true,
        widgets: [
          {
            name: 'QuickVoiceWidget',
            displayName: 'HUSHH Quick Voice',
            description: 'Record and send a private voice Drop to one contact.',
            android: { targetCellWidth: 4, targetCellHeight: 2, resizeMode: 'vertical' },
          },
          {
            name: 'VoiceInboxWidget',
            displayName: 'HUSHH Voice Inbox',
            description: 'See your latest Drop and play it from your home screen.',
            android: { targetCellWidth: 4, targetCellHeight: 2, resizeMode: 'vertical' },
          },
          {
            name: 'FavouriteContactsWidget',
            displayName: 'HUSHH Circle',
            description: 'Quick call or Drop for your favourite contacts.',
            android: { targetCellWidth: 4, targetCellHeight: 4, resizeMode: 'both' },
          },
          {
            name: 'PresenceWidget',
            displayName: 'HUSHH Presence',
            description: 'Your availability at a glance. Tap to cycle it while HUSHH is running.',
            android: { targetCellWidth: 4, targetCellHeight: 2, resizeMode: 'vertical' },
          },
        ],
      },
    ],
    ['./plugins/withHushhNative.js', { enableKeystore: true, enableAudioBridge: true }],
  ],
  experiments: { reactCompiler: false },
  extra: {
    appEnv,
    apiUrl,
    wsUrl,
  },
};

export default config as ExpoConfig;