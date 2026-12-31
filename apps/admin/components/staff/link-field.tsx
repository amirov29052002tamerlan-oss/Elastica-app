'use client';

import { APP_LINKS, contentLinkSchema } from '@elastica/shared';
import { Field, Input, Select } from '@/components/ui/field';
import { useT } from '@/lib/i18n';

/** '' = leads nowhere; otherwise a screen of the app or an https:// address. */
export const linkOk = (link: string) => !link || contentLinkSchema.safeParse(link).success;

const isApp = (link: string) => (APP_LINKS as readonly string[]).includes(link);

/** Where a banner or a mailing leads: a list of the app's screens or a web page. */
export function LinkField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  const kind = !value ? '' : isApp(value) ? value : 'url';
  return (
    <div className="flex flex-col gap-4">
      <Field label={t('link.label')}>
        {(id) => (
          <Select
            id={id}
            value={kind}
            onChange={(e) => onChange(e.target.value === 'url' ? 'https://' : e.target.value)}
          >
            <option value="">{t('link.none')}</option>
            {APP_LINKS.map((l) => (
              <option key={l} value={l}>
                {t(`link.${l.slice('app:'.length)}`)}
              </option>
            ))}
            <option value="url">{t('link.url')}</option>
          </Select>
        )}
      </Field>
      {kind === 'url' ? (
        <Field
          label={t('link.urlLabel')}
          error={value !== 'https://' && !linkOk(value) ? t('link.urlHint') : undefined}
          hint={t('link.urlHint')}
        >
          {(id) => (
            <Input
              id={id}
              type="url"
              value={value}
              // an emptied field stays a web page, not «leads nowhere»
              onChange={(e) => onChange(e.target.value.trim() || 'https://')}
            />
          )}
        </Field>
      ) : null}
    </div>
  );
}
