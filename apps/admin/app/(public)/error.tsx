'use client';

import { adminTranslate } from '@/lib/i18n/admin-translate';

/** The API does not answer. Both languages: the error page does not know the chosen one. */
export default function PublicError() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-3 p-6 text-center">
      <p>{adminTranslate('ru', 'site.unavailable')}</p>
      <p lang="kk">{adminTranslate('kk', 'site.unavailable')}</p>
    </main>
  );
}
