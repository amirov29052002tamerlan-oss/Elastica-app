'use client';

import type { Locale } from '@elastica/shared';
import { createContext, useContext } from 'react';
import { adminTranslate, type T } from './admin-translate';

export { adminTranslate, type T };

export const LocaleContext = createContext<Locale>('ru');

export function useT(): T {
  const locale = useContext(LocaleContext);
  return (key, params) => adminTranslate(locale, key, params);
}
