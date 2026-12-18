import { DEFAULT_LOCALE, type Locale, resources } from '@elastica/shared';

type Tree = { [k: string]: string | Tree };

/** Looks up an i18n key of packages/shared (ru, kk) and fills {{params}}. */
export function translate(
  locale: Locale,
  key: string,
  params: Record<string, string | number> = {},
): string {
  const find = (l: Locale) =>
    key
      .split('.')
      .reduce<string | Tree | undefined>(
        (node, part) => (typeof node === 'object' ? node[part] : undefined),
        resources[l].translation as unknown as Tree,
      );
  const hit = find(locale) ?? find(DEFAULT_LOCALE);
  const text = typeof hit === 'string' ? hit : key;
  return text.replace(/\{\{(\w+)\}\}/g, (_, p: string) => String(params[p] ?? ''));
}
