'use client';

import { type SettingsPatch, settingsUpdate } from '@elastica/api-client';
import { DEFAULT_SETTINGS, type Settings, type SettingKey } from '@elastica/shared';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, Select } from '@/components/ui/field';
import { Card, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useSettings } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

// Keys grouped the way the studio thinks about them. Every key of `settingsSchema` is here once.
// geo_check_enabled and geo_radius_m are not shown: version 1.0 of the app does not ask for the
// location (stage 8), so switching the check on would refuse every check-in.
const GROUPS: Array<{ key: string; keys: SettingKey[] }> = [
  {
    key: 'booking',
    keys: [
      'booking_window_days',
      'booking_close_minutes',
      'free_cancel_hours',
      'late_cancel_burns',
      'no_show_burns',
      'no_show_after_end_min',
      'max_active_bookings',
    ],
  },
  {
    key: 'waitlist',
    keys: ['waitlist_enabled', 'waitlist_confirm_minutes', 'waitlist_auto_book_hours'],
  },
  {
    key: 'checkin',
    keys: [
      'checkin_open_min',
      'checkin_close_min',
      'checkin_mode',
      'checkin_rate_limit_per_min',
      'qr_rotate_sec',
      'qr_token_ttl_sec',
    ],
  },
  { key: 'memberships', keys: ['auto_activate_days'] },
  {
    key: 'payments',
    keys: ['online_sale_enabled', 'order_ttl_minutes', 'kaspi_manual_url', 'trial_once_per_client'],
  },
  {
    key: 'notifications',
    keys: [
      'reminder_hours',
      'notify_visits_left',
      'notify_expiry_days',
      'quiet_hours_start',
      'quiet_hours_end',
      'marketing_max_per_week',
    ],
  },
  {
    key: 'login',
    keys: [
      'otp_ttl_sec',
      'otp_max_attempts',
      'otp_resend_sec',
      'otp_max_per_hour',
      'otp_max_per_hour_ip',
      'otp_max_per_day_total',
    ],
  },
  { key: 'app', keys: ['min_app_version', 'app_store_url', 'google_play_url'] },
  { key: 'studio', keys: ['timezone', 'studio_contacts'] },
  {
    key: 'altegio',
    keys: [
      'altegio_mode',
      'altegio_import_weeks',
      'altegio_reconcile_time',
      'altegio_sync_max_attempts',
    ],
  },
];

const ENUMS: Partial<Record<SettingKey, readonly string[]>> = {
  checkin_mode: ['kiosk_qr', 'client_qr'],
  altegio_mode: ['import', 'mirror', 'off'],
};

/** Text settings that may be empty: stored as null. */
const NULLABLE_TEXT = new Set<SettingKey>([
  'kaspi_manual_url',
  'min_app_version',
  'app_store_url',
  'google_play_url',
]);

const CONTACTS = ['phone', 'whatsapp', 'instagram', 'two_gis_url'] as const;

type Draft = Record<string, string | boolean | Record<string, string>>;

function toDraft(s: Settings): Draft {
  const d: Draft = {};
  for (const [k, v] of Object.entries(s)) {
    if (typeof v === 'boolean') d[k] = v;
    else if (v && typeof v === 'object')
      d[k] = Object.fromEntries(Object.entries(v).map(([a, b]) => [a, (b as string | null) ?? '']));
    else d[k] = v === null ? '' : String(v);
  }
  return d;
}

/** Only changed keys go to the server; numbers are parsed back, empty contacts become null. */
function diff(draft: Draft, base: Settings): { patch: Record<string, unknown>; bad: string[] } {
  const patch: Record<string, unknown> = {};
  const bad: string[] = [];
  for (const k of Object.keys(DEFAULT_SETTINGS) as SettingKey[]) {
    const def = DEFAULT_SETTINGS[k];
    const v = draft[k];
    let value: unknown = v;
    if (typeof def === 'number') {
      value = Number(v);
      if (v === '' || !Number.isFinite(value) || (value as number) < 0) {
        bad.push(k);
        continue;
      }
    } else if (NULLABLE_TEXT.has(k)) {
      value = String(v ?? '').trim() || null;
    } else if (k === 'studio_contacts') {
      value = Object.fromEntries(
        Object.entries(v as Record<string, string>).map(([a, b]) => [a, b.trim() || null]),
      );
    }
    if (JSON.stringify(value) !== JSON.stringify(base[k])) patch[k] = value;
  }
  return { patch, bad };
}

export default function SettingsPage() {
  const t = useT();
  const { branches } = useStaff();
  const [branchId, setBranchId] = useState<string | null>(null);
  const settings = useSettings(branchId);
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    if (settings.data) setDraft(toDraft(settings.data as Settings));
  }, [settings.data]);
  const { patch, bad } = useMemo(
    () =>
      draft && settings.data ? diff(draft, settings.data as Settings) : { patch: {}, bad: [] },
    [draft, settings.data],
  );
  const dirty = Object.keys(patch).length > 0;
  const save = useMutate(
    () => unwrap(settingsUpdate(patch as SettingsPatch, branchId ? { branchId } : undefined)),
    { invalidate: [qk.settings(branchId)], done: 'settings.saved' },
  );
  const set = (k: string, v: Draft[string]) => setDraft((d) => ({ ...d!, [k]: v }));

  return (
    <>
      <PageHeader
        title={t('settings.title')}
        actions={
          <>
            <Button
              variant="outline"
              disabled={!dirty}
              onClick={() => setDraft(toDraft(settings.data as Settings))}
            >
              {t('settings.reset')}
            </Button>
            <Button
              disabled={!dirty || bad.length > 0 || save.isPending}
              onClick={() => save.mutate(undefined)}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <p className="mt-1 text-sm text-muted">{t('settings.subtitle')}</p>
      </PageHeader>
      <div className="mb-4 max-w-sm">
        <Field
          label={t('settings.scope')}
          hint={branchId ? t('settings.branchHint') : t('settings.globalHint')}
        >
          {(id) => (
            <Select
              id={id}
              value={branchId ?? ''}
              onChange={(e) => setBranchId(e.target.value || null)}
            >
              <option value="">{t('settings.global')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {!draft ? (
        <SkeletonRows rows={8} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {GROUPS.map((g) => (
            <Card key={g.key}>
              <h2 className="mb-4 text-lg font-semibold">{t(`settings.group.${g.key}`)}</h2>
              <div className="flex flex-col gap-4">
                {g.keys.map((k) => {
                  const def = DEFAULT_SETTINGS[k];
                  const label = t(`settings.key.${k}`);
                  const hint = t('settings.defaultIs', {
                    v:
                      typeof def === 'boolean'
                        ? t(def ? 'common.yes' : 'common.no')
                        : typeof def === 'object'
                          ? '—'
                          : String(def),
                  });
                  if (typeof def === 'boolean')
                    return (
                      <Checkbox
                        key={k}
                        label={label}
                        checked={draft[k] as boolean}
                        onChange={(e) => set(k, e.target.checked)}
                      />
                    );
                  if (k === 'studio_contacts') {
                    const c = draft[k] as Record<string, string>;
                    return (
                      <div key={k} className="grid gap-3 sm:grid-cols-2">
                        {CONTACTS.map((ck) => (
                          <Field key={ck} label={t(`settings.contact.${ck}`)}>
                            {(id) => (
                              <Input
                                id={id}
                                value={c[ck] ?? ''}
                                onChange={(e) => set(k, { ...c, [ck]: e.target.value })}
                              />
                            )}
                          </Field>
                        ))}
                      </div>
                    );
                  }
                  const opts = ENUMS[k];
                  return (
                    <Field
                      key={k}
                      label={label}
                      hint={hint}
                      error={bad.includes(k) ? t('settings.badNumber') : undefined}
                    >
                      {(id) =>
                        opts ? (
                          <Select
                            id={id}
                            value={draft[k] as string}
                            onChange={(e) => set(k, e.target.value)}
                          >
                            {opts.map((o) => (
                              <option key={o} value={o}>
                                {t(`settings.option.${o}`)}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <Input
                            id={id}
                            type={
                              typeof def === 'number'
                                ? 'number'
                                : k.startsWith('quiet_hours')
                                  ? 'time'
                                  : 'text'
                            }
                            min={typeof def === 'number' ? 0 : undefined}
                            step={typeof def === 'number' ? 'any' : undefined}
                            value={draft[k] as string}
                            onChange={(e) => set(k, e.target.value)}
                            className={NULLABLE_TEXT.has(k) ? undefined : 'max-w-48'}
                          />
                        )
                      }
                    </Field>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
