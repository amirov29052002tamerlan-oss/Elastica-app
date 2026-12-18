import type { Locale } from '@elastica/shared';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { useAppConfig } from '../data/queries';

/** Current time, re-rendered every `ms` (countdowns, the QR button). */
export function useNow(ms = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function useLocale(): Locale {
  const { i18n } = useTranslation();
  return i18n.language === 'kk' ? 'kk' : 'ru';
}

/** Picks the field of the current language: loc(x.nameRu, x.nameKk). */
export function useLoc() {
  const locale = useLocale();
  return (ru: string | null | undefined, kk: string | null | undefined) =>
    (locale === 'kk' ? kk || ru : ru || kk) ?? '';
}

/** Studio time zone from the settings (CLAUDE.md: Asia/Almaty by default). */
export function useTz(): string {
  return useAppConfig().data?.timezone ?? 'Asia/Almaty';
}

/** Vibration on a successful booking and check-in. */
export const haptic = {
  success: () => {
    if (Platform.OS !== 'web')
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => undefined,
      );
  },
  error: () => {
    if (Platform.OS !== 'web')
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
  },
};
