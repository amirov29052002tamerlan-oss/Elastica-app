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
    },
  },
  android: {
    package: 'kz.elastica.app',
    permissions: ['CAMERA'],
  },
  plugins: [
    'expo-router',
    'expo-localization',
    [
      'expo-camera',
      { cameraPermission: 'Камера нужна, чтобы отсканировать QR-код на стойке студии.' },
    ],
    'expo-notifications',
  ],
  experiments: { typedRoutes: true },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  },
};

export default config;
