import ru from './ru.json' with { type: 'json' };
import kk from './kk.json' with { type: 'json' };

export const resources = {
  ru: { translation: ru },
  kk: { translation: kk },
} as const;

export const DEFAULT_LOCALE = 'ru' as const;
export type TranslationTree = typeof ru;
