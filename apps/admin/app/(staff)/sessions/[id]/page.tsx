'use client';

import {
  type RosterEntry,
  bookingsBook,
  bookingsCancel,
  checkinsManual,
  checkinsUndo,
  scheduleCancel,
  scheduleDetail,
} from '@elastica/api-client';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, Pencil, UserPlus, X } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Textarea } from '@/components/ui/field';
import { Badge, Card, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { ClientPicker } from '@/components/staff/client-picker';
import { unwrap } from '@/lib/api';
import { fmtDay, fmtPhone, fmtTime, fullName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useRosterLive } from '@/lib/staff/live';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useRoster } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';
import { SessionForm } from '../../schedule/session-form';
import { zonedDate } from '@elastica/shared';

const STATUS_TONE = {
  booked: 'neutral',
  attended: 'success',
  cancelled: 'neutral',
  late_cancel: 'warning',
  no_show: 'danger',
} as const;

/** Newcomer: fewer visits than this before today. */
const NEWCOMER_VISITS = 3;

export default function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useT();
  const { isAdmin, tz } = useStaff();
  const session = useQuery({ queryKey: qk.session(id), queryFn: () => unwrap(scheduleDetail(id)) });
  const roster = useRoster(id);
  useRosterLive(id, () => {
    void roster.refetch();
    void session.refetch();
  });
  const [edit, setEdit] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [remove, setRemove] = useState<RosterEntry | null>(null);
  const [undo, setUndo] = useState<RosterEntry | null>(null);

  const invalidate = [qk.roster(id), qk.session(id), qk.sessions];
  const checkin = useMutate((bookingId: string) => unwrap(checkinsManual(bookingId, {})), {
    invalidate,
    done: 'roster.checkedIn',
  });
  const book = useMutate((userId: string) => unwrap(bookingsBook({ sessionId: id, userId })), {
    invalidate,
    done: 'roster.booked',
    onSuccess: () => setAddOpen(false),
  });

  const s = session.data;
  const entries = roster.data?.entries ?? [];
  const active = entries.filter((e) => e.status === 'booked' || e.status === 'attended');
  const startsSoon = s ? Date.parse(s.startsAt) - Date.now() < 3 * 3600_000 : false;

  const columns: Array<Column<RosterEntry>> = [
    {
      header: t('roster.client'),
      cell: (r) => {
        const e = r;
        const name = fullName(e);
        return (
          <div className="flex flex-col">
            <span className="flex items-center gap-2 font-medium">
              {isAdmin ? (
                <Link className="hover:underline" href={`/clients/${e.userId}`}>
                  {name}
                </Link>
              ) : (
                name
              )}
              {e.visitsInStudio < NEWCOMER_VISITS ? (
                <Badge tone="accent">{t('roster.newcomer')}</Badge>
              ) : null}
            </span>
            {e.phone ? <span className="text-xs text-muted">{fmtPhone(e.phone)}</span> : null}
          </div>
        );
      },
    },
    { header: t('roster.visits'), cell: (r) => r.visitsInStudio },
    { header: t('roster.membership'), cell: (r) => r.membershipName ?? '—' },
    {
      header: t('roster.status'),
      cell: (r) => (
        <Badge tone={STATUS_TONE[r.status]}>
          {t(`bookingStatus.${r.status}`)}
          {r.checkedInAt ? ` · ${fmtTime(r.checkedInAt, tz)}` : ''}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: (r) => {
        const e = r;
        return (
          <div className="flex justify-end gap-2">
            {e.status === 'booked' || e.status === 'no_show' ? (
              <Button
                size="sm"
                onClick={() => checkin.mutate(e.bookingId)}
                disabled={checkin.isPending}
              >
                <Check className="size-4" aria-hidden />
                {t('roster.markAttended')}
              </Button>
            ) : null}
            {isAdmin && e.status === 'attended' ? (
              <Button size="sm" variant="outline" onClick={() => setUndo(e)}>
                {t('roster.undo')}
              </Button>
            ) : null}
            {isAdmin && e.status === 'booked' ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('roster.remove')}
                onClick={() => setRemove(e)}
              >
                <X className="size-4" />
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <>
      <Link
        href={isAdmin ? '/schedule' : '/trainer'}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {isAdmin ? t('nav.schedule') : t('nav.trainer')}
      </Link>
      {!s ? (
        <SkeletonRows rows={3} />
      ) : (
        <>
          <PageHeader
            title={
              <span className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="inline-block size-3 rounded-full"
                  style={{ background: s.classType.color }}
                />
                {s.classType.nameRu}
                {s.status === 'cancelled' ? (
                  <Badge tone="danger">{t('sessionStatus.cancelled')}</Badge>
                ) : null}
              </span>
            }
            actions={
              isAdmin && s.status === 'scheduled' ? (
                <>
                  <Button variant="outline" onClick={() => setEdit(true)}>
                    <Pencil className="size-4" aria-hidden />
                    {t('session.edit')}
                  </Button>
                  <Button variant="outline" onClick={() => setCancelOpen(true)}>
                    {t('session.cancel')}
                  </Button>
                  <Button onClick={() => setAddOpen(true)} disabled={s.free <= 0}>
                    <UserPlus className="size-4" aria-hidden />
                    {t('roster.add')}
                  </Button>
                </>
              ) : null
            }
          >
            <p className="mt-1 text-sm text-muted">
              <span className="capitalize">{fmtDay(zonedDate(new Date(s.startsAt), tz))}</span>,{' '}
              {fmtTime(s.startsAt, tz)}–{fmtTime(s.endsAt, tz)} · {fullName(s.trainer)} ·{' '}
              {s.room.name}
            </p>
          </PageHeader>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <Card>
              <p className="text-sm text-muted">{t('session.booked')}</p>
              <p className="text-2xl font-bold">
                {s.booked} / {s.capacity}
              </p>
            </Card>
            <Card>
              <p className="text-sm text-muted">{t('session.attended')}</p>
              <p className="text-2xl font-bold">
                {entries.filter((e) => e.status === 'attended').length}
              </p>
            </Card>
            <Card>
              <p className="text-sm text-muted">{t('session.waitlist')}</p>
              <p className="text-2xl font-bold">{s.waitlist}</p>
            </Card>
          </div>
        </>
      )}
      <h2 className="mb-3 text-lg font-semibold">{t('roster.title')}</h2>
      {roster.isLoading ? (
        <SkeletonRows />
      ) : (
        <DataTable
          columns={columns}
          data={[...active, ...entries.filter((e) => !active.includes(e))]}
          rowKey={(r) => r.bookingId}
          empty={t('roster.empty')}
        />
      )}
      {roster.data?.waitlist.length ? (
        <>
          <h2 className="mt-8 mb-3 text-lg font-semibold">{t('session.waitlist')}</h2>
          <ol className="flex flex-col gap-2">
            {roster.data.waitlist.map((w) => (
              <li
                key={w.id}
                className="flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3 text-sm"
              >
                <span>
                  {w.position ? `${w.position}. ` : ''}
                  {fullName(w)}
                </span>
                <Badge tone={w.status === 'offered' ? 'warning' : 'neutral'}>
                  {t(`waitlistStatus.${w.status}`)}
                </Badge>
              </li>
            ))}
          </ol>
        </>
      ) : null}

      {s ? <SessionForm open={edit} onClose={() => setEdit(false)} session={s} /> : null}
      <CancelSessionDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        sessionId={id}
        booked={active.length}
      />
      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title={t('roster.add')}>
        <p className="mb-3 text-sm text-muted">{t('roster.addHint')}</p>
        <ClientPicker
          autoFocus
          exclude={active.map((e) => e.userId)}
          onPick={(c) => book.mutate(c.id)}
        />
      </Dialog>
      <RemoveDialog
        entry={remove}
        onClose={() => setRemove(null)}
        late={startsSoon}
        invalidate={invalidate}
      />
      <UndoDialog entry={undo} onClose={() => setUndo(null)} invalidate={invalidate} />
    </>
  );
}

function CancelSessionDialog({
  open,
  onClose,
  sessionId,
  booked,
}: {
  open: boolean;
  onClose: () => void;
  sessionId: string;
  booked: number;
}) {
  const t = useT();
  const [reason, setReason] = useState('');
  const cancel = useMutate(() => unwrap(scheduleCancel(sessionId, { reason })), {
    invalidate: [qk.session(sessionId), qk.roster(sessionId), qk.sessions],
    done: 'session.cancelled',
    onSuccess: onClose,
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('session.cancelTitle')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.back')}
          </Button>
          <Button
            variant="danger"
            disabled={!reason.trim() || cancel.isPending}
            onClick={() => cancel.mutate(undefined)}
          >
            {t('session.cancelConfirm')}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm">{t('session.cancelText', { n: booked })}</p>
      <Field label={t('common.reason')}>
        {(id) => (
          <Textarea
            id={id}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        )}
      </Field>
    </Dialog>
  );
}

function RemoveDialog({
  entry,
  onClose,
  late,
  invalidate,
}: {
  entry: RosterEntry | null;
  onClose: () => void;
  late: boolean;
  invalidate: ReadonlyArray<readonly unknown[]>;
}) {
  const t = useT();
  const [asLate, setAsLate] = useState(false);
  const [reason, setReason] = useState('');
  const remove = useMutate(
    () => unwrap(bookingsCancel(entry!.bookingId, { asLate, reason: reason || undefined })),
    {
      invalidate: [...invalidate],
      done: 'roster.removed',
      onSuccess: onClose,
    },
  );
  return (
    <Dialog
      open={!!entry}
      onClose={onClose}
      title={t('roster.removeTitle', { name: entry ? fullName(entry) : '' })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.back')}
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate(undefined)}
          >
            {t('roster.remove')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Checkbox
          label={t('roster.asLate')}
          checked={asLate}
          onChange={(e) => setAsLate(e.target.checked)}
        />
        {late && !asLate ? <p className="text-sm text-warning">{t('roster.lateHint')}</p> : null}
        <Field label={t('common.reason')}>
          {(id) => (
            <Textarea
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

function UndoDialog({
  entry,
  onClose,
  invalidate,
}: {
  entry: RosterEntry | null;
  onClose: () => void;
  invalidate: ReadonlyArray<readonly unknown[]>;
}) {
  const t = useT();
  const [reason, setReason] = useState('');
  const undo = useMutate(() => unwrap(checkinsUndo(entry!.bookingId, { reason })), {
    invalidate: [...invalidate],
    done: 'roster.undone',
    onSuccess: onClose,
  });
  return (
    <Dialog
      open={!!entry}
      onClose={onClose}
      title={t('roster.undoTitle')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.back')}
          </Button>
          <Button
            disabled={reason.trim().length < 3 || undo.isPending}
            onClick={() => undo.mutate(undefined)}
          >
            {t('roster.undo')}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm">{t('roster.undoText')}</p>
      <Field label={t('common.reason')}>
        {(id) => (
          <Textarea
            id={id}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        )}
      </Field>
    </Dialog>
  );
}
