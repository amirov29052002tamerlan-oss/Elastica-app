import { SiteShell } from '@/components/public/site-shell';
import { Card } from '@/components/ui/misc';
import { adminTranslate } from '@/lib/i18n/admin-translate';
import { type PageProps, loadStudio, pageLocale } from '@/lib/public-site';

/** The studio's home page: Apple asks an organization for a working site, not a placeholder. */
export default async function AboutPage(props: PageProps) {
  const locale = await pageLocale(props);
  const t = (key: string) => adminTranslate(locale, key);
  const { config, classTypes } = await loadStudio();
  const { phone, whatsapp, instagram, twoGisUrl } = config.contacts;
  const contacts = [
    phone && { href: `tel:${phone}`, label: `${t('site.call')}: ${phone}` },
    whatsapp && { href: `https://wa.me/${whatsapp.replace(/\D/g, '')}`, label: 'WhatsApp' },
    instagram && {
      href: `https://instagram.com/${instagram.replace(/^@/, '')}`,
      label: `Instagram: @${instagram.replace(/^@/, '')}`,
    },
    twoGisUrl && { href: twoGisUrl, label: '2ГИС' },
  ].filter((x) => !!x);
  const stores = [
    config.appStoreUrl && { href: config.appStoreUrl, label: t('site.appStore') },
    config.googlePlayUrl && { href: config.googlePlayUrl, label: t('site.googlePlay') },
  ].filter((x) => !!x);

  return (
    <SiteShell locale={locale} path="/about" title={t('site.title')}>
      <p className="text-lg leading-relaxed">{t('site.lead')}</p>
      {stores.length ? (
        <div className="flex flex-wrap gap-3">
          {stores.map((s) => (
            <a
              key={s.href}
              href={s.href}
              className="flex min-h-12 items-center rounded-xl bg-accent px-5 font-medium text-accent-foreground"
            >
              {s.label}
            </a>
          ))}
        </div>
      ) : (
        <p className="text-muted">{t('site.soon')}</p>
      )}
      {config.branches.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">{t('site.branches')}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {config.branches.map((b) => (
              <li key={b.id}>
                <Card className="h-full">
                  <p className="font-semibold">{b.name}</p>
                  {b.address ? <p className="text-sm text-muted">{b.address}</p> : null}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {classTypes.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">{t('site.classes')}</h2>
          <ul className="flex flex-col gap-4">
            {classTypes.map((c) => {
              const about = locale === 'kk' ? c.descriptionKk : c.descriptionRu;
              return (
                <li key={c.id}>
                  <p className="font-medium">{locale === 'kk' ? c.nameKk : c.nameRu}</p>
                  {about ? <p className="text-sm text-muted">{about}</p> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {contacts.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold">{t('site.contacts')}</h2>
          <ul>
            {contacts.map((c) => (
              <li key={c.href}>
                <a
                  href={c.href}
                  className="inline-flex min-h-11 items-center text-accent underline"
                >
                  {c.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </SiteShell>
  );
}
