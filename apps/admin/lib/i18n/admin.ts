'use client';

import type { Locale } from '@elastica/shared';
import { createContext, useContext } from 'react';
import { kk } from './kk';
import { ru } from './ru';
import { translate } from './translate';

type Tree = { [k: string]: string | Tree };
export type T = (key: string, params?: Record<string, string | number>) => string;

const dicts: Record<Locale, Tree> = { ru, kk };

/**
 * Admin texts (apps/admin/lib/i18n/{ru,kk}.ts); `errors.*`, `common.*` and other shared keys
 * come from packages/shared. Missing Kazakh text falls back to Russian.
 */
export function adminTranslate(
  locale: Locale,
  key: string,
  params: Record<string, string | number> = {},
) {
  const find = (l: Locale) =>
    key
      .split('.')
      .reduce<string | Tree | undefined>(
        (n, p) => (typeof n === 'object' ? n[p] : undefined),
        dicts[l],
      );
  const hit = find(locale) ?? find('ru');
  if (typeof hit !== 'string') return translate(locale, key, params);
  return hit.replace(/\{\{(\w+)\}\}/g, (_, p: string) => String(params[p] ?? ''));
}

export const LocaleContext = createContext<Locale>('ru');

export function useT(): T {
  const locale = useContext(LocaleContext);
  return (key, params) => adminTranslate(locale, key, params);
}
