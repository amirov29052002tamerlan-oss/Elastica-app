import { adminTranslate } from '@/lib/i18n/admin-translate';
import { type LegalKind, type PageProps, loadLegal, pageLocale } from '@/lib/public-site';
import { SiteShell } from './site-shell';

/** A text the studio publishes in the admin: the same one the app shows. */
export async function LegalPage({
  kind,
  path,
  ...props
}: PageProps & { kind: LegalKind; path: string }) {
  const locale = await pageLocale(props);
  const doc = await loadLegal(kind);
  const date = doc?.publishedAt
    ? new Date(doc.publishedAt).toLocaleDateString(locale === 'kk' ? 'kk-KZ' : 'ru-RU', {
        timeZone: 'Asia/Almaty',
      })
    : null;
  return (
    <SiteShell locale={locale} path={path} title={adminTranslate(locale, `legal.${kind}`)}>
      {date ? (
        <p className="text-sm text-muted">{adminTranslate(locale, 'site.version', { date })}</p>
      ) : null}
      <div className="leading-relaxed break-words whitespace-pre-wrap">
        {doc
          ? locale === 'kk'
            ? doc.bodyKk
            : doc.bodyRu
          : adminTranslate(locale, 'site.notPublished')}
      </div>
    </SiteShell>
  );
}
