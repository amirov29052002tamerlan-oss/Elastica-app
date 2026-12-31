import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { adminTranslate } from '@/lib/i18n/admin-translate';

// The studio's public pages: privacy policy, offer, rules and account deletion for the stores,
// and a page about the studio. On production they live on the site's own domain (infra/production/
// Caddyfile), which serves nothing else of the admin. ?lang=kk switches the language.
export const metadata: Metadata = {
  title: adminTranslate('ru', 'site.title'),
  description: adminTranslate('ru', 'site.description'),
  robots: { index: true, follow: true },
};

export default function PublicLayout({ children }: { children: ReactNode }) {
  return children;
}
