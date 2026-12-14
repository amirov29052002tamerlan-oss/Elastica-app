import type { Locale } from '@elastica/shared';

/** First supported language from the device list; Russian by default. */
export function pickLocale(deviceTags: readonly string[]): Locale {
  for (const tag of deviceTags) {
    const lang = tag.toLowerCase().split('-')[0];
    if (lang === 'kk' || lang === 'ru') return lang;
  }
  return 'ru';
}
