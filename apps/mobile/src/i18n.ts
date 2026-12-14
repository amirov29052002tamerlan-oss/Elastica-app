import { DEFAULT_LOCALE, resources } from '@elastica/shared';
import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { pickLocale } from './locale';

// All UI text goes through keys from packages/shared/src/i18n (ru, kk).
void i18n.use(initReactI18next).init({
  resources,
  lng: pickLocale(getLocales().map((l) => l.languageTag)),
  fallbackLng: DEFAULT_LOCALE,
  interpolation: { escapeValue: false },
});

export default i18n;
