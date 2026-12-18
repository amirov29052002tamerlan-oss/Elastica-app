'use client';

import { type Session, scheduleCreate, scheduleUpdate } from '@elastica/api-client';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { unwrap } from '@/lib/api';
import { fromLocalInput, toLocalInput } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useClassTypes, useRooms, useTrainers } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

export interface SessionDraft {
  startsAt: string;
  roomId?: string;
}

/** Create a session, or move one / replace its trainer / change capacity. */
export function SessionForm({
  open,
  onClose,
  draft,
  session,
}: {
  open: boolean;
  onClose: () => void;
  draft?: SessionDraft;
  session?: Session;
}) {
  const t = useT();
  const { branch, tz } = useStaff();
  const classTypes = useClassTypes();
  const trainers = useTrainers();
  const rooms = useRooms(branch?.id);
  const [f, setF] = useState({
    classTypeId: '',
    trainerId: '',
    roomId: '',
    startsAt: '',
    durationMin: 55,
    capacity: '',
    level: '',
  });
  useEffect(() => {
    if (!open) return;
    if (session) {
      setF({
        classTypeId: session.classType.id,
        trainerId: session.trainer.id,
        roomId: session.room.id,
        startsAt: toLocalInput(session.startsAt, tz),
        durationMin: session.durationMin,
        capacity: String(session.capacity),
        level: session.level ?? '',
      });
    } else {
      setF((x) => ({
        ...x,
        roomId: draft?.roomId ?? rooms.data?.find((r) => r.isActive)?.id ?? '',
        startsAt: draft ? toLocalInput(draft.startsAt, tz) : '',
        capacity: '',
      }));
    }
  }, [open, session, draft, tz, rooms.data]);

  const invalidate = [qk.sessions];
  const create = useMutate(
    () =>
      unwrap(
        scheduleCreate({
          classTypeId: f.classTypeId,
          trainerId: f.trainerId,
          roomId: f.roomId,
          startsAt: fromLocalInput(f.startsAt, tz),
          durationMin: Number(f.durationMin),
          capacity: f.capacity ? Number(f.capacity) : undefined,
          level: f.level || null,
        }),
      ),
    { invalidate, done: 'schedule.created', onSuccess: onClose },
  );
  const update = useMutate(
    () =>
      unwrap(
        scheduleUpdate(session!.id, {
          trainerId: f.trainerId,
          roomId: f.roomId,
          startsAt: fromLocalInput(f.startsAt, tz),
          durationMin: Number(f.durationMin),
          capacity: Number(f.capacity),
          level: f.level || null,
        }),
      ),
    { invalidate, done: 'schedule.saved', onSuccess: onClose },
  );
  const busy = create.isPending || update.isPending;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const ready =
    f.classTypeId && f.trainerId && f.roomId && f.startsAt && Number(f.durationMin) >= 10;

  const activeTrainers = (trainers.data ?? []).filter((x) => x.isActive || x.id === f.trainerId);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={session ? t('schedule.editTitle') : t('schedule.newTitle')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!ready || busy}
            onClick={() => (session ? update.mutate(undefined) : create.mutate(undefined))}
          >
            {session ? t('common.save') : t('schedule.create')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('schedule.classType')} className="sm:col-span-2">
          {(id) => (
            <Select
              id={id}
              value={f.classTypeId}
              onChange={set('classTypeId')}
              disabled={!!session}
            >
              <option value="">—</option>
              {(classTypes.data ?? [])
                .filter((c) => !c.isArchived || c.id === f.classTypeId)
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
              {activeTrainers.map((x) => (
                <option key={x.id} value={x.id}>
                  {[x.firstName, x.lastName].filter(Boolean).join(' ')}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('schedule.room')}>
          {(id) => (
            <Select id={id} value={f.roomId} onChange={set('roomId')}>
              <option value="">—</option>
              {(rooms.data ?? [])
                .filter((r) => r.isActive || r.id === f.roomId)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.defaultCapacity})
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label={t('schedule.startsAt')} hint={t('schedule.studioTime', { tz })}>
          {(id) => (
            <Input
              id={id}
              type="datetime-local"
              value={f.startsAt}
              onChange={set('startsAt')}
              step={300}
            />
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
        <Field
          label={t('schedule.capacity')}
          hint={session ? undefined : t('schedule.capacityHint')}
        >
          {(id) => (
            <Input
              id={id}
              type="number"
              min={1}
              max={500}
              value={f.capacity}
              onChange={set('capacity')}
            />
          )}
        </Field>
        <Field label={t('schedule.level')}>
          {(id) => <Input id={id} value={f.level} onChange={set('level')} maxLength={40} />}
        </Field>
      </div>
    </Dialog>
  );
}
