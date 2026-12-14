import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string; sentryDsn?: string };

/** API origin, e.g. https://api.elastica.kz (EXPO_PUBLIC_API_URL at build time). */
export const API_URL = (
  process.env.EXPO_PUBLIC_API_URL ??
  extra.apiUrl ??
  'http://localhost:3000'
).replace(/\/$/, '');

/** Sentry is off without a DSN (local development, tests). */
export const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN ?? extra.sentryDsn ?? '';

export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';
