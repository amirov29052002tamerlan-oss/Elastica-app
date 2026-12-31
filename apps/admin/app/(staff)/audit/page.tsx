'use client';

import type { AuditEntry } from '@elastica/api-client';
import { addDays, zonedDate } from '@elastica/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Badge, Card, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { fmtDateTime, fromLocalInput } from '@/lib/format';
import { type T, useT } from '@/lib/i18n';
import { useAudit, useStaffList } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

const ENTITIES = [
  'campaign',
  'report',
  'membership',
  'booking',
  'class_session',
  'schedule_template',
  'schedule',
  'user',
  'client_note',
  'order',
  'membership_type',
  'class_type',
  'trainer',
  'room',
  'branch',
  'goal',
  'banner',
  'legal_document',
  'kiosk_device',
  'setting',
] as const;

const PAGE = 30;

/** A translation if there is one, else the raw code: new audit actions still show up readable. */
const label = (t: T, key: string, raw: string) => {
  const s = t(key);
  return s === key ? raw : s;
};

export default function AuditPage() {
  const t = useT();
  const { tz, isOwner } = useStaff();
  const staff = useStaffList();
  const today = zonedDate(new Date(), tz);
  const [entity, setEntity] = useState('');
  const [actorId, setActorId] = useState('');
  const [entityId, setEntityId] = useState('');
  const [from, setFrom] = useState(addDays(today, -7));
  const [to, setTo] = useState(today);
  const [page, setPage] = useState(1);
  const list = useAudit({
    entity: entity || undefined,
    actorId: actorId || undefined,
    entityId: entityId.trim() || undefined,
    from: from ? fromLocalInput(`${from}T00:00`, tz) : undefined,
    to: to ? fromLocalInput(`${addDays(to, 1)}T00:00`, tz) : undefined,
    page,
    pageSize: PAGE,
  });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE));
  const reset =
    <V,>(fn: (v: V) => void) =>
    (v: V) => {
      fn(v);
      setPage(1);
    };
  return (
    <>
      <PageHeader title={t('audit.title')}>
        <p className="mt-1 text-sm text-muted">{t('audit.subtitle')}</p>
      </PageHeader>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label={t('audit.entity')}>
          {(id) => (
            <Select id={id} value={entity} onChange={(e) => reset(setEntity)(e.target.value)}>
              <option value="">{t('audit.all')}</option>
              {ENTITIES.map((e) => (
                <option key={e} value={e}>
                  {label(t, `audit.entities.${e}`, e)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('audit.actor')}>
          {(id) => (
            <Select
              id={id}
              value={actorId}
              onChange={(e) => reset(setActorId)(e.target.value)}
              disabled={!isOwner && !staff.data}
            >
              <option value="">{t('audit.all')}</option>
              {(staff.data ?? []).map((s) => (
                <option key={s.userId} value={s.userId}>
                  {[s.firstName, s.lastName].filter(Boolean).join(' ') || s.phone}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('audit.entityId')}>
          {(id) => (
            <Input
              id={id}
              value={entityId}
              onChange={(e) => reset(setEntityId)(e.target.value)}
              placeholder="uuid"
            />
          )}
        </Field>
        <Field label={t('audit.from')}>
          {(id) => (
            <Input
              id={id}
              type="date"
              value={from}
              onChange={(e) => reset(setFrom)(e.target.value)}
            />
          )}
        </Field>
        <Field label={t('audit.to')}>
          {(id) => (
            <Input id={id} type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} />
          )}
        </Field>
      </div>
      {list.isLoading ? (
        <SkeletonRows />
      ) : !list.data?.items.length ? (
        <EmptyState title={t('audit.empty')} />
      ) : (
        <div className="flex flex-col gap-2">
          {list.data.items.map((e) => (
            <Entry key={e.id} e={e} tz={tz} />
          ))}
        </div>
      )}
      {pages > 1 ? (
        <div className="mt-4 flex items-center justify-end gap-2 text-sm">
          <Button
            size="sm"
            variant="outline"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            {t('common.prev')}
          </Button>
          <span className="text-muted">
            {page} / {pages}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            {t('common.next')}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function Entry({ e, tz }: { e: AuditEntry; tz: string }) {
  const t = useT();
  const changes = diffKeys(e.before, e.after);
  return (
    <Card className="p-4">
      <details>
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-muted">{fmtDateTime(e.createdAt, tz)}</span>
          <span className="font-medium">{e.actorName ?? t('audit.system')}</span>
          <Badge>{label(t, `audit.entities.${e.entity}`, e.entity)}</Badge>
          <span>{label(t, `audit.actions.${e.action}`, e.action)}</span>
          {e.reason ? <span className="text-muted">«{e.reason}»</span> : null}
        </summary>
        <div className="mt-3 overflow-x-auto">
          <p className="mb-2 font-mono text-xs text-muted">
            {e.entity} {e.entityId}
          </p>
          {changes.length ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 pr-4 font-medium">{t('audit.field')}</th>
                  <th className="py-1 pr-4 font-medium">{t('audit.before')}</th>
                  <th className="py-1 font-medium">{t('audit.after')}</th>
                </tr>
              </thead>
              <tbody>
                {changes.map(([k, b, a]) => (
                  <tr key={k} className="border-t border-border align-top">
                    <td className="py-1 pr-4 font-mono">{k}</td>
                    <td className="py-1 pr-4 font-mono break-all text-danger">{show(b)}</td>
                    <td className="py-1 font-mono break-all text-success">{show(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-xs text-muted">{t('audit.noDiff')}</p>
          )}
        </div>
      </details>
    </Card>
  );
}

const show = (v: unknown) => (v === undefined ? '—' : JSON.stringify(v));

/** Top-level keys whose values differ between before and after. */
function diffKeys(before: unknown, after: unknown): Array<[string, unknown, unknown]> {
  const b = (before && typeof before === 'object' ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === 'object' ? after : {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  return keys
    .filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]))
    .map((k) => [k, b[k], a[k]]);
}
