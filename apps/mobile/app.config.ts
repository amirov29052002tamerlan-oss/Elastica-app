import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'Elastica',
  slug: 'elastica',
  scheme: 'elastica',
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'kz.elastica.app',
    supportsTablet: false,
    infoPlist: {
      NSCameraUsageDescription: 'Камера нужна, чтобы отсканировать QR-код на стойке студии.',
      NSCalendarsUsageDescription: 'Чтобы добавить занятие в ваш календарь.',
      NSCalendarsWriteOnlyAccessUsageDescription: 'Чтобы добавить занятие в ваш календарь.',
      NSLocationWhenInUseUsageDescription:
        'Студия может проверять, что вы рядом, когда вы отмечаетесь по QR.',
    },
  },
  android: {
    package: 'kz.elastica.app',
    permissions: ['CAMERA', 'READ_CALENDAR', 'WRITE_CALENDAR', 'ACCESS_COARSE_LOCATION'],
  },
  plugins: [
    'expo-router',
    'expo-localization',
    [
      'expo-camera',
      { cameraPermission: 'Камера нужна, чтобы отсканировать QR-код на стойке студии.' },
    ],
    'expo-notifications',
    'expo-secure-store',
    'expo-font',
    ['expo-calendar', { calendarPermission: 'Чтобы добавить занятие в ваш календарь.' }],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Студия может проверять, что вы рядом, когда вы отмечаетесь по QR.',
      },
    ],
  ],
  experiments: { typedRoutes: true },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
    sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? '',
    // EAS project id: needed for push tokens (`eas init` prints it)
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
};

export default config;
