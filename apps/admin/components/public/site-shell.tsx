import type { Locale } from '@elastica/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { adminTranslate } from '@/lib/i18n/admin-translate';

const DOCS = [
  ['/privacy', 'legal.privacy'],
  ['/offer', 'legal.offer'],
  ['/rules', 'legal.studio_rules'],
  ['/consent', 'legal.pd_consent'],
  ['/delete-account', 'site.deleteLink'],
] as const;

export const withLang = (path: string, locale: Locale) =>
  locale === 'kk' ? `${path}?lang=kk` : path;

/** Header with the language switch, content, footer with the documents. */
export function SiteShell({
  locale,
  path,
  title,
  children,
}: {
  locale: Locale;
  path: string;
  title: string;
  children: ReactNode;
}) {
  const t = (key: string) => adminTranslate(locale, key);
  const other: Locale = locale === 'kk' ? 'ru' : 'kk';
  return (
    <div lang={locale} className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-8 px-5 py-6">
      <header className="flex items-center justify-between gap-4">
        <Link
          href={withLang('/about', locale)}
          aria-label={`Elastica, ${t('site.home')}`}
          className="flex min-h-11 items-center text-xl font-bold text-accent"
        >
          Elastica
        </Link>
        <Link
          href={withLang(path, other)}
          hrefLang={other}
          lang={other}
          className="flex min-h-11 items-center px-2 text-sm underline"
        >
          {other === 'kk' ? 'Қазақша' : 'Русский'}
        </Link>
      </header>
      <main className="flex flex-1 flex-col gap-6">
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        {children}
      </main>
      <footer className="border-t border-border pt-4">
        <nav aria-label={t('site.documents')} className="flex flex-wrap gap-x-5">
          {DOCS.map(([href, key]) => (
            <Link
              key={href}
              href={withLang(href, locale)}
              className="flex min-h-11 items-center text-sm text-muted underline"
            >
              {t(key)}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
