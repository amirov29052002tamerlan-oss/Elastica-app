import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALTEGIO_IMPORT_ENTITIES,
  ALTEGIO_MISMATCH_FIELDS,
  ALTEGIO_MODES,
  ALTEGIO_RUN_STATUSES,
  APP_LINKS,
  BOOKING_STATUSES,
  CAMPAIGN_STATUSES,
  DEFAULT_SETTINGS,
  LEDGER_OPS,
  LEGAL_KINDS,
  MEMBERSHIP_STATUSES,
  ORDER_STATUSES,
  PAYMENT_PROVIDERS,
  REPORT_KINDS,
  SEGMENT_KINDS,
  SEGMENT_PARAMS,
  STUDIO_PAYMENT_METHODS,
  VISIT_METHODS,
} from '@elastica/shared';
import { describe, expect, it } from 'vitest';
import { adminTranslate } from './admin';
import { kk } from './kk';
import { ru } from './ru';

const ROOT = join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory())
      return name === 'node_modules' || name === '.next' || name === 'kiosk' ? [] : sources(p);
    return /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [p] : [];
  });
}

const code = ['app', 'components', 'lib']
  .flatMap((d) => sources(join(ROOT, d)))
  .map((f) => readFileSync(f, 'utf8'));

// t('a.b'), done: 'a.b', key: 'nav.x'
const staticKeys = new Set(
  code.flatMap((src) => [
    ...[...src.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)].map((m) => m[1]!),
    ...[...src.matchAll(/\b(?:done|key): '([a-z]+\.[a-zA-Z0-9_.]+)'/g)].map((m) => m[1]!),
  ]),
);

const resolves = (locale: 'ru' | 'kk', key: string) => adminTranslate(locale, key) !== key;

describe('admin i18n', () => {
  it('every key used in the code has a text', () => {
    expect(staticKeys.size).toBeGreaterThan(200);
    const missing = [...staticKeys].filter((k) => !resolves('ru', k));
    expect(missing).toEqual([]);
  });

  it('keys built from enums have texts in both languages', () => {
    const dynamic = [
      ...BOOKING_STATUSES.map((s) => `bookingStatus.${s}`),
      ...MEMBERSHIP_STATUSES.map((s) => `membershipStatus.${s}`),
      ...ORDER_STATUSES.map((s) => `orderStatus.${s}`),
      ...LEDGER_OPS.map((s) => `ledger.${s}`),
      ...LEGAL_KINDS.map((s) => `legal.${s}`),
      ...STUDIO_PAYMENT_METHODS.map((s) => `provider.${s}`),
      ...Object.keys(DEFAULT_SETTINGS).map((k) => `settings.key.${k}`),
      ...ALTEGIO_IMPORT_ENTITIES.map((e) => `altegio.entityName.${e}`),
      ...ALTEGIO_MISMATCH_FIELDS.map((f) => `altegio.mismatch.${f}`),
      ...ALTEGIO_RUN_STATUSES.map((s) => `altegio.runStatus.${s}`),
      ...ALTEGIO_MODES.flatMap((m) => [`altegio.modeHint.${m}`, `settings.option.${m}`]),
      ...APP_LINKS.map((l) => `link.${l.slice(4)}`),
      ...PAYMENT_PROVIDERS.map((p) => `provider.${p}`),
      ...REPORT_KINDS.flatMap((r) => [`reports.tab.${r}`, `reports.note.${r}`]),
      ...VISIT_METHODS.map((m) => `reports.visitMethod.${m}`),
      ...CAMPAIGN_STATUSES.map((c) => `campaigns.status.${c}`),
      ...SEGMENT_KINDS.flatMap((k) => [
        `campaigns.segment.${k}`,
        `campaigns.segmentHint.${k}`,
        ...Object.keys(SEGMENT_PARAMS[k]).map((p) => `campaigns.${p}.${k}`),
      ]),
      ...['no_consent', 'weekly_limit', 'account_closed', 'cancelled'].map(
        (r) => `campaigns.reason.${r}`,
      ),
      ...['adjust', 'freeze', 'unfreeze', 'extend', 'cancel', 'history'].map(
        (a) => `membership.action.${a}`,
      ),
      ...[1, 2, 3, 4, 5, 6, 7].flatMap((d) => [`weekday.${d}`, `weekdayShort.${d}`]),
    ];
    for (const l of ['ru', 'kk'] as const)
      expect(dynamic.filter((k) => !resolves(l, k))).toEqual([]);
  });

  it('kk has exactly the keys of ru', () => {
    const flat = (o: object, p = ''): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === 'string' ? [p + k] : flat(v as object, `${p}${k}.`),
      );
    expect(flat(kk).sort()).toEqual(flat(ru).sort());
  });

  it('fills params and falls back to shared keys', () => {
    expect(adminTranslate('ru', 'membership.left', { left: 3, total: 8 })).toBe('Осталось 3 из 8');
    expect(adminTranslate('kk', 'errors.NO_SEATS')).not.toBe('errors.NO_SEATS');
  });
});
