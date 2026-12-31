import type { ExpoConfig } from 'expo/config';
import { palette } from '@elastica/shared';
import { version } from './package.json';
import kk from './locales/kk.json';
import ru from './locales/ru.json';

const profile = process.env.EAS_BUILD_PROFILE;
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

// A store build with a forgotten variable would install fine and never sign anybody in.
if (process.env.EAS_BUILD === 'true' && profile !== 'development') {
  if (!apiUrl.startsWith('https://')) throw new Error('EXPO_PUBLIC_API_URL must be https://…');
  if (!process.env.EAS_PROJECT_ID) throw new Error('EAS_PROJECT_ID is not set: no push tokens');
}

// The app never asks for the microphone or reminders. Apple wants a text because the camera and
// calendar modules contain the code.
const usage = ru.ios;

const config: ExpoConfig = {
  name: 'Elastica',
  slug: 'elastica',
  scheme: 'elastica',
  version,
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  // permission texts in the language of the phone
  locales: { ru, kk },
  ios: {
    // permanent after the first upload to App Store Connect
    bundleIdentifier: 'kz.elastica.app',
    supportsTablet: false,
    icon: {
      light: './assets/icon.png',
      dark: './assets/icon-dark.png',
      tinted: './assets/icon-tinted.png',
    },
    infoPlist: {
      CFBundleDevelopmentRegion: 'ru',
      // only HTTPS: no export compliance questions for each build
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    // permanent after the first upload to Google Play
    package: 'kz.elastica.app',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-foreground.png',
      monochromeImage: './assets/adaptive-foreground.png',
      backgroundColor: palette.light.accent,
    },
    // Firebase config for push: a file variable on EAS, never in the repository
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
    permissions: ['android.permission.CAMERA', 'android.permission.POST_NOTIFICATIONS'],
    // what libraries add and the app does not use
    blockedPermissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.READ_CALENDAR',
      'android.permission.WRITE_CALENDAR',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      // the development menu draws over other apps, store builds must not
      ...(profile === 'preview' || profile === 'production'
        ? ['android.permission.SYSTEM_ALERT_WINDOW']
        : []),
    ],
  },
  plugins: [
    'expo-router',
    'expo-localization',
    [
      'expo-splash-screen',
      {
        image: './assets/splash.png',
        imageWidth: 140,
        backgroundColor: palette.light.background,
        dark: { image: './assets/splash-dark.png', backgroundColor: palette.dark.background },
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission: usage.NSCameraUsageDescription,
        microphonePermission: usage.NSMicrophoneUsageDescription,
        recordAudioAndroid: false,
      },
    ],
    ['expo-notifications', { icon: './assets/notification-icon.png', color: palette.light.accent }],
    [
      'expo-calendar',
      {
        calendarPermission: usage.NSCalendarsUsageDescription,
        remindersPermission: usage.NSRemindersUsageDescription,
      },
    ],
    ['expo-secure-store', { faceIDPermission: false }],
    'expo-font',
  ],
  experiments: { typedRoutes: true },
  extra: {
    apiUrl,
    sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? '',
    // EAS project id: needed for push tokens (`eas init` prints it)
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
};

export default config;
