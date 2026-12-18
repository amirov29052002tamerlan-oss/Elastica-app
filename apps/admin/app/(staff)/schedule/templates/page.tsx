'use client';

import {
  type CreateTemplate,
  type ScheduleTemplate,
  type TemplatePreview,
  scheduleAdminPreview,
  scheduleCreateTemplates,
  scheduleUpdateTemplate,
} from '@elastica/api-client';
import { addDays, zonedDate } from '@elastica/shared';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { Badge, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtDay } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useClassTypes, useRooms, useTemplates, useTrainers } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';
import { cn } from '@/lib/utils';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export default function TemplatesPage() {
  const t = useT();
  const { branch, tz } = useStaff();
  const templates = useTemplates();
  const classTypes = useClassTypes();
  const trainers = useTrainers();
  const rooms = useRooms(branch?.id);
  const [open, setOpen] = useState(false);
  const today = zonedDate(new Date(), tz);

  const names = useMemo(
    () => ({
      ct: new Map((classTypes.data ?? []).map((c) => [c.id, c.nameRu])),
      tr: new Map(
        (trainers.data ?? []).map((x) => [
          x.id,
          [x.firstName, x.lastName].filter(Boolean).join(' '),
        ]),
      ),
      room: new Map((rooms.data ?? []).map((r) => [r.id, r.name])),
    }),
    [classTypes.data, trainers.data, rooms.data],
  );
  const roomIds = new Set((rooms.data ?? []).map((r) => r.id));
  const rows = (templates.data ?? []).filter((x) => roomIds.has(x.roomId));

  const end = useMutate((id: string) => unwrap(scheduleUpdateTemplate(id, { validTo: today })), {
    invalidate: [qk.templates],
    done: 'templates.ended',
  });

  const columns: Array<Column<ScheduleTemplate>> = [
    { header: t('templates.weekday'), cell: (r) => t(`weekday.${r.weekday}`) },
    {
      header: t('templates.time'),
      cell: (r) => `${r.startTime} · ${t('common.min', { n: r.durationMin })}`,
    },
    { header: t('schedule.classType'), cell: (r) => names.ct.get(r.classTypeId) ?? '—' },
    { header: t('schedule.trainer'), cell: (r) => names.tr.get(r.trainerId) ?? '—' },
    { header: t('schedule.room'), cell: (r) => names.room.get(r.roomId) ?? '—' },
    { header: t('schedule.capacity'), cell: (r) => r.capacity },
    {
      header: t('templates.period'),
      cell: (r) => {
        const x = r;
        const ended = x.validTo && x.validTo < today;
        return (
          <span className="flex items-center gap-2">
            {fmtDay(x.validFrom)} — {x.validTo ? fmtDay(x.validTo) : t('templates.noEnd')}
            {ended ? <Badge>{t('templates.endedBadge')}</Badge> : null}
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: '',
      cell: (r) =>
        !r.validTo || r.validTo > today ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => end.mutate(r.id)}
            disabled={end.isPending}
          >
            {t('templates.end')}
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title={t('templates.title')}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {t('templates.new')}
          </Button>
        }
      >
        <p className="mt-1 max-w-2xl text-sm text-muted">{t('templates.subtitle')}</p>
      </PageHeader>
      {templates.isLoading ? (
        <SkeletonRows />
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          rowKey={(r) => r.id}
          empty={t('templates.empty')}
        />
      )}
      <TemplateForm open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function TemplateForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { branch, tz } = useStaff();
  const classTypes = useClassTypes();
  const trainers = useTrainers();
  const rooms = useRooms(branch?.id);
  const today = zonedDate(new Date(), tz);
  const [f, setF] = useState({
    classTypeId: '',
    trainerId: '',
    roomId: '',
    weekdays: [] as number[],
    startTime: '19:00',
    durationMin: '55',
    capacity: '',
    validFrom: today,
    validTo: addDays(today, 90),
  });
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setPreview(null);
    setF((x) => ({ ...x, [k]: e.target.value }));
  };
  const body = (): CreateTemplate => ({
    classTypeId: f.classTypeId,
    trainerId: f.trainerId,
    roomId: f.roomId || rooms.data?.find((r) => r.isActive)?.id || '',
    weekdays: [...f.weekdays].sort(),
    startTime: f.startTime,
    durationMin: Number(f.durationMin),
    capacity: f.capacity ? Number(f.capacity) : undefined,
    validFrom: f.validFrom,
    validTo: f.validTo || null,
  });
  const ready =
    f.classTypeId && f.trainerId && f.weekdays.length && /^\d\d:\d\d$/.test(f.startTime);
  const check = useMutate(() => unwrap(scheduleAdminPreview(body())), { onSuccess: setPreview });
  const create = useMutate(() => unwrap(scheduleCreateTemplates(body())), {
    invalidate: [qk.templates, qk.sessions],
    done: 'templates.created',
    onSuccess: () => {
      setPreview(null);
      onClose();
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={t('templates.new')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {preview ? (
            <Button disabled={create.isPending} onClick={() => create.mutate(undefined)}>
              {t('templates.createN', { n: preview.dates.length })}
            </Button>
          ) : (
            <Button disabled={!ready || check.isPending} onClick={() => check.mutate(undefined)}>
              {t('templates.preview')}
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('schedule.classType')}>
          {(id) => (
            <Select id={id} value={f.classTypeId} onChange={set('classTypeId')}>
              <option value="">—</option>
              {(classTypes.data ?? [])
                .filter((c) => !c.isArchived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameRu}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label={t('schedule.trainer')}>
          {(id) => (
            <Select id={id} value={f.trainerId} onChange={set('trainerId')}>
              <option value="">—</option>
              {(trainers.data ?? [])
                .filter((x) => x.isActive)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {[x.firstName, x.lastName].filter(Boolean).join(' ')}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label={t('schedule.room')}>
          {(id) => (
            <Select
              id={id}
              value={f.roomId || rooms.data?.find((r) => r.isActive)?.id || ''}
              onChange={set('roomId')}
            >
              {(rooms.data ?? [])
                .filter((r) => r.isActive)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <fieldset className="sm:col-span-3">
          <legend className="mb-1.5 text-sm font-medium">{t('templates.weekdays')}</legend>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((d) => {
              const on = f.weekdays.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setPreview(null);
                    setF((x) => ({
                      ...x,
                      weekdays: on ? x.weekdays.filter((w) => w !== d) : [...x.weekdays, d],
                    }));
                  }}
                  className={cn(
                    'min-h-10 min-w-12 rounded-xl border px-3 text-sm font-medium',
                    on
                      ? 'border-accent bg-accent text-accent-foreground'
                      : 'border-border bg-surface',
                  )}
                >
                  {t(`weekdayShort.${d}`)}
                </button>
              );
            })}
          </div>
        </fieldset>
        <Field label={t('templates.time')} hint={t('schedule.studioTime', { tz })}>
          {(id) => (
            <Input id={id} type="time" value={f.startTime} onChange={set('startTime')} step={300} />
          )}
        </Field>
        <Field label={t('schedule.duration')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={10}
              max={600}
              value={f.durationMin}
              onChange={set('durationMin')}
            />
          )}
        </Field>
        <Field label={t('schedule.capacity')} hint={t('schedule.capacityHint')}>
          {(id) => (
            <Input id={id} type="number" min={1} value={f.capacity} onChange={set('capacity')} />
          )}
        </Field>
        <Field label={t('templates.validFrom')}>
          {(id) => <Input id={id} type="date" value={f.validFrom} onChange={set('validFrom')} />}
        </Field>
        <Field label={t('templates.validTo')} hint={t('templates.validToHint')}>
          {(id) => <Input id={id} type="date" value={f.validTo} onChange={set('validTo')} />}
        </Field>
      </div>
      {preview ? (
        <div className="mt-4 rounded-xl bg-surface-muted p-4 text-sm" aria-live="polite">
          <p className="font-medium">{t('templates.willCreate', { n: preview.dates.length })}</p>
          <p className="mt-1 text-muted">{preview.dates.map((d) => fmtDay(d)).join(', ') || '—'}</p>
          {preview.conflicts.length ? (
            <>
              <p className="mt-3 font-medium text-danger">
                {t('templates.conflicts', { n: preview.conflicts.length })}
              </p>
              <ul className="mt-1 list-inside list-disc text-muted">
                {preview.conflicts.map((c) => (
                  <li key={c.date}>
                    {fmtDay(c.date)}: {t(`templates.${c.reason}`)}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p className="mt-3 text-xs text-muted">{t('templates.horizon')}</p>
        </div>
      ) : null}
    </Dialog>
  );
}
