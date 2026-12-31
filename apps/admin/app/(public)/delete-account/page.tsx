import type { Metadata } from 'next';
import { SiteShell } from '@/components/public/site-shell';
import { adminTranslate } from '@/lib/i18n/admin-translate';
import { type PageProps, pageLocale } from '@/lib/public-site';
import { DeleteAccountForm } from './form';

export const metadata: Metadata = { title: adminTranslate('ru', 'site.del.title') };

/**
 * Account deletion without the app. Google Play asks for this page: it names the app, says what is
 * deleted and what is kept, and the request is made right here.
 */
export default async function DeleteAccountPage(props: PageProps) {
  const locale = await pageLocale(props);
  const t = (key: string) => adminTranslate(locale, key);
  return (
    <SiteShell locale={locale} path="/delete-account" title={t('site.del.title')}>
      <p>{t('site.del.intro')}</p>
      <DeleteAccountForm locale={locale} />
      <section>
        <h2 className="font-semibold">{t('site.del.deletedTitle')}</h2>
        <p className="text-muted">{t('site.del.deleted')}</p>
      </section>
      <section>
        <h2 className="font-semibold">{t('site.del.keptTitle')}</h2>
        <p className="text-muted">{t('site.del.kept')}</p>
      </section>
    </SiteShell>
  );
}
