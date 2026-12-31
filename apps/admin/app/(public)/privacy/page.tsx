import type { Metadata } from 'next';
import { LegalPage } from '@/components/public/legal-page';
import { adminTranslate } from '@/lib/i18n/admin-translate';
import type { PageProps } from '@/lib/public-site';

export const metadata: Metadata = { title: `${adminTranslate('ru', 'legal.privacy')} — Elastica` };

export default function Page(props: PageProps) {
  return <LegalPage kind="privacy" path="/privacy" {...props} />;
}
