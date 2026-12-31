'use client';

import {
  type ClientBooking,
  type ClientRow,
  type Membership,
  type Order,
  clientsAdminAddNote,
  clientsAdminDeleteNote,
  clientsAdminMerge,
  clientsAdminUpdate,
} from '@elastica/api-client';
import { normalizePhone } from '@elastica/shared';
import { ArrowLeft, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ClientPicker } from '@/components/staff/client-picker';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/field';
import { Badge, Card, EmptyState, PageHeader, SkeletonRows, Tabs } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtMoney, fmtPhone, fullName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { OrderDialog } from '@/components/staff/order-dialog';
import { qk, useClient, useClientBookings, useClientOrders } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';
import { type MembershipAction, MembershipActionDialog, SellDialog } from './membership-dialogs';

const statusTone = {
  active: 'success',
  pending_activation: 'warning',
  frozen: 'accent',
  expired: 'neutral',
  cancelled: 'danger',
} as const;

const bookingTone = {
  booked: 'accent',
  attended: 'success',
  cancelled: 'neutral',
  late_cancel: 'warning',
  no_show: 'danger',
} as const;

export default function ClientCardPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const { tz, isOwner } = useStaff();
  const client = useClient(id);
  const [tab, setTab] = useState<'visits' | 'orders' | 'notes'>('visits');
  const [sell, setSell] = useState(false);
  const [edit, setEdit] = useState(false);
  const [merge, setMerge] = useState(false);
  const [action, setAction] = useState<{ m: Membership; a: MembershipAction } | null>(null);
  const block = useMutate((isBlocked: boolean) => unwrap(clientsAdminUpdate(id, { isBlocked })), {
    invalidate: [qk.client(id), qk.clients],
    done: 'clients.saved',
  });

  if (client.isLoading) return <SkeletonRows rows={6} />;
  const c = client.data;
  if (!c) return <EmptyState title={t('clients.notFound')} />;

  const actionsFor = (m: Membership): MembershipAction[] => {
    const list: MembershipAction[] = ['history'];
    if (m.status === 'cancelled' || m.status === 'expired') return list;
    list.unshift('adjust');
    if (m.status === 'frozen') list.push('unfreeze');
    else if (m.status === 'active') list.push('freeze');
    list.push('extend');
    if (isOwner) list.push('cancel');
    return list;
  };

  return (
    <>
      <Link
        href="/clients"
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {t('clients.title')}
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {fullName(c) || fmtPhone(c.phone)}
            {c.isBlocked ? <Badge tone="danger">{t('clients.blocked')}</Badge> : null}
            {c.mergedIntoId ? <Badge>{t('clients.merged')}</Badge> : null}
          </span>
        }
        actions={
          c.mergedIntoId ? (
            <Link href={`/clients/${c.mergedIntoId}`}>
              <Button variant="outline">{t('clients.openMain')}</Button>
            </Link>
          ) : (
            <>
              <Button onClick={() => setSell(true)} disabled={c.isBlocked}>
                {t('clients.sell')}
              </Button>
              <Button variant="outline" onClick={() => setEdit(true)}>
                {t('clients.edit')}
              </Button>
              <Button variant="outline" onClick={() => setMerge(true)}>
                {t('clients.merge')}
              </Button>
              <Button
                variant="ghost"
                onClick={() => block.mutate(!c.isBlocked)}
                disabled={block.isPending}
              >
                {c.isBlocked ? t('clients.unblock') : t('clients.block')}
              </Button>
            </>
          )
        }
      >
        <p className="mt-1 text-sm text-muted">
          {fmtPhone(c.phone)}
          {c.birthDate
            ? ` · ${t('clients.born', { date: fmtDate(`${c.birthDate}T12:00:00Z`, 'UTC') })}`
            : ''}{' '}
          · {t('clients.visitsTotal', { n: c.visitsTotal })} ·{' '}
          {t('clients.since', { date: fmtDate(c.createdAt, tz) })} ·{' '}
          {c.marketingConsent === null
            ? t('clients.marketing.unknown')
            : c.marketingConsent
              ? t('clients.marketing.yes')
              : t('clients.marketing.no')}
        </p>
      </PageHeader>

      <section className="mb-6">
        <h2 className="mb-3 text-lg font-semibold">{t('clients.memberships')}</h2>
        {c.memberships.length === 0 ? (
          <EmptyState
            title={t('clients.noMemberships')}
            action={
              c.mergedIntoId || c.isBlocked ? null : (
                <Button onClick={() => setSell(true)}>{t('clients.sell')}</Button>
              )
            }
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {c.memberships.map((m) => (
              <Card key={m.id} data-testid="membership-card">
                <div className="mb-2 flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{m.nameRu}</h3>
                  <Badge tone={statusTone[m.status]}>{t(`membershipStatus.${m.status}`)}</Badge>
                </div>
                <p className="text-2xl font-bold" data-testid="visits-left">
                  {m.visitsTotal === null
                    ? t('membership.unlimited')
                    : t('membership.left', { left: m.visitsLeft ?? 0, total: m.visitsTotal })}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {m.reserved ? `${t('membership.reserved', { n: m.reserved })} · ` : ''}
                  {m.expiresAt
                    ? t('membership.until', { date: fmtDate(m.expiresAt, tz) })
                    : t('membership.notStarted')}
                  {m.status === 'frozen' && m.frozenUntil
                    ? ` · ${t('membership.frozenUntil', { date: fmtDate(m.frozenUntil, tz) })}`
                    : ''}
                </p>
                <div className="mt-3 flex flex-wrap gap-1">
                  {actionsFor(m).map((a) => (
                    <Button
                      key={a}
                      size="sm"
                      variant={a === 'cancel' ? 'danger' : 'outline'}
                      onClick={() => setAction({ m, a })}
                    >
                      {t(`membership.action.${a}`)}
                    </Button>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'visits', label: t('clients.tabVisits') },
          { value: 'orders', label: t('clients.tabOrders') },
          { value: 'notes', label: t('clients.tabNotes', { n: c.notes.length }) },
        ]}
      />
      {tab === 'visits' ? <Visits id={id} /> : null}
      {tab === 'orders' ? <Orders id={id} /> : null}
      {tab === 'notes' ? <Notes id={id} notes={c.notes} /> : null}

      <SellDialog open={sell} onClose={() => setSell(false)} userId={id} />
      <MembershipActionDialog
        membership={action?.m ?? null}
        action={action?.a ?? null}
        onClose={() => setAction(null)}
        userId={id}
      />
      <EditDialog open={edit} onClose={() => setEdit(false)} client={c} />
      <MergeDialog open={merge} onClose={() => setMerge(false)} main={c} />
    </>
  );
}

function Visits({ id }: { id: string }) {
  const t = useT();
  const { tz } = useStaff();
  const rows = useClientBookings(id);
  const columns: Array<Column<ClientBooking>> = [
    {
      header: t('clients.when'),
      cell: (b) => <span className="whitespace-nowrap">{fmtDateTime(b.session.startsAt, tz)}</span>,
    },
    {
      header: t('clients.class'),
      cell: (b) => (
        <Link href={`/sessions/${b.session.id}`} className="font-medium hover:underline">
          {b.session.classTypeNameRu}
        </Link>
      ),
    },
    { header: t('schedule.trainer'), cell: (b) => b.session.trainerName },
    { header: t('roster.membership'), cell: (b) => b.membershipName ?? '—' },
    {
      header: t('roster.status'),
      cell: (b) => <Badge tone={bookingTone[b.status]}>{t(`bookingStatus.${b.status}`)}</Badge>,
    },
  ];
  if (rows.isLoading) return <SkeletonRows />;
  if (!rows.data?.length) return <EmptyState title={t('clients.noVisits')} />;
  return <DataTable columns={columns} data={rows.data} rowKey={(b) => b.id} />;
}

function Orders({ id }: { id: string }) {
  const t = useT();
  const { tz } = useStaff();
  const rows = useClientOrders(id);
  const [openId, setOpenId] = useState<string | null>(null);
  const columns: Array<Column<Order>> = [
    { header: '№', cell: (o) => <span className="font-mono text-xs">{o.number}</span> },
    { header: t('clients.when'), cell: (o) => fmtDateTime(o.paidAt ?? o.createdAt, tz) },
    { header: t('sale.type'), cell: (o) => o.membershipTypeName },
    {
      header: t('clients.amount'),
      cell: (o) => <span className="whitespace-nowrap">{fmtMoney(o.amountKzt)}</span>,
    },
    { header: t('sale.method'), cell: (o) => t(`provider.${o.provider}`) },
    {
      header: t('roster.status'),
      cell: (o) => (
        <Badge tone={o.status === 'paid' ? 'success' : 'neutral'}>
          {t(`orderStatus.${o.status}`)}
        </Badge>
      ),
    },
    { header: t('clients.soldBy'), cell: (o) => o.soldByName ?? '—' },
  ];
  if (rows.isLoading) return <SkeletonRows />;
  if (!rows.data?.length) return <EmptyState title={t('clients.noOrders')} />;
  return (
    <>
      <DataTable
        columns={columns}
        data={rows.data}
        rowKey={(o) => o.id}
        onRowClick={(o) => setOpenId(o.id)}
      />
      <OrderDialog id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

function Notes({
  id,
  notes,
}: {
  id: string;
  notes: Array<{ id: string; body: string; authorName: string | null; createdAt: string }>;
}) {
  const t = useT();
  const { tz } = useStaff();
  const [body, setBody] = useState('');
  const add = useMutate(() => unwrap(clientsAdminAddNote(id, { body: body.trim() })), {
    invalidate: [qk.client(id)],
    onSuccess: () => setBody(''),
  });
  const del = useMutate((noteId: string) => unwrap(clientsAdminDeleteNote(noteId)), {
    invalidate: [qk.client(id)],
  });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <Textarea
          aria-label={t('clients.noteLabel')}
          placeholder={t('clients.notePlaceholder')}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={2000}
        />
        <Button
          className="self-end"
          disabled={!body.trim() || add.isPending}
          onClick={() => add.mutate(undefined)}
        >
          {t('clients.addNote')}
        </Button>
      </div>
      {notes.map((n) => (
        <Card key={n.id} className="p-4">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm whitespace-pre-wrap">{n.body}</p>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('clients.deleteNote')}
              onClick={() => del.mutate(n.id)}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted">
            {n.authorName ?? '—'} · {fmtDateTime(n.createdAt, tz)}
          </p>
        </Card>
      ))}
    </div>
  );
}

function EditDialog({
  open,
  onClose,
  client,
}: {
  open: boolean;
  onClose: () => void;
  client: {
    id: string;
    phone: string | null;
    firstName: string | null;
    lastName: string | null;
    birthDate: string | null;
  };
}) {
  const t = useT();
  const [form, setForm] = useState({ phone: '', firstName: '', lastName: '', birthDate: '' });
  useEffect(() => {
    if (open)
      setForm({
        phone: client.phone ?? '',
        firstName: client.firstName ?? '',
        lastName: client.lastName ?? '',
        birthDate: client.birthDate ?? '',
      });
  }, [open, client]);
  const phone = normalizePhone(form.phone);
  const save = useMutate(
    () =>
      unwrap(
        clientsAdminUpdate(client.id, {
          phone: phone ?? undefined,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          birthDate: form.birthDate || null,
        }),
      ),
    { invalidate: [qk.client(client.id), qk.clients], done: 'clients.saved', onSuccess: onClose },
  );
  const valid = !!phone && form.firstName.trim() && form.lastName.trim();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('clients.edit')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!valid || save.isPending} onClick={() => save.mutate(undefined)}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('clients.phone')}
          className="sm:col-span-2"
          error={form.phone && !phone ? t('login.badPhone') : undefined}
        >
          {(id) => <Input id={id} type="tel" value={form.phone} onChange={set('phone')} />}
        </Field>
        <Field label={t('clients.firstName')}>
          {(id) => <Input id={id} value={form.firstName} onChange={set('firstName')} />}
        </Field>
        <Field label={t('clients.lastName')}>
          {(id) => <Input id={id} value={form.lastName} onChange={set('lastName')} />}
        </Field>
        <Field label={t('clients.birthDate')} hint={t('common.optional')}>
          {(id) => <Input id={id} type="date" value={form.birthDate} onChange={set('birthDate')} />}
        </Field>
      </div>
    </Dialog>
  );
}

/** Merge a duplicate into this client. Irreversible, so both cards are shown side by side first. */
function MergeDialog({
  open,
  onClose,
  main,
}: {
  open: boolean;
  onClose: () => void;
  main: {
    id: string;
    phone: string | null;
    firstName: string | null;
    lastName: string | null;
    visitsTotal: number;
    memberships: Membership[];
  };
}) {
  const t = useT();
  const router = useRouter();
  const [dup, setDup] = useState<ClientRow | null>(null);
  const [comment, setComment] = useState('');
  useEffect(() => {
    if (open) {
      setDup(null);
      setComment('');
    }
  }, [open]);
  const run = useMutate(
    () => unwrap(clientsAdminMerge(main.id, { duplicateId: dup!.id, comment: comment.trim() })),
    {
      invalidate: [qk.clients],
      done: 'clients.mergedDone',
      onSuccess: () => {
        onClose();
        router.refresh();
      },
    },
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={t('clients.mergeTitle')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={!dup || comment.trim().length < 3 || run.isPending}
            onClick={() => run.mutate(undefined)}
          >
            {t('clients.mergeConfirm')}
          </Button>
        </>
      }
    >
      {!dup ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">{t('clients.mergePick')}</p>
          <ClientPicker onPick={setDup} exclude={[main.id]} autoFocus />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="p-4">
              <p className="text-xs font-medium text-success uppercase">{t('clients.mergeKeep')}</p>
              <p className="font-semibold">{fullName(main)}</p>
              <p className="text-sm text-muted">{fmtPhone(main.phone)}</p>
              <p className="text-sm">{t('clients.visitsTotal', { n: main.visitsTotal })}</p>
              <p className="text-sm">{t('clients.membershipsN', { n: main.memberships.length })}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-medium text-danger uppercase">
                {t('clients.mergeRemove')}
              </p>
              <p className="font-semibold">{fullName(dup)}</p>
              <p className="text-sm text-muted">{fmtPhone(dup.phone)}</p>
              <p className="text-sm">{t('clients.membershipsN', { n: dup.activeMemberships })}</p>
              <Button size="sm" variant="ghost" className="mt-1" onClick={() => setDup(null)}>
                {t('clients.mergeOther')}
              </Button>
            </Card>
          </div>
          <p className="rounded-xl bg-warning/10 p-3 text-sm">{t('clients.mergeWarning')}</p>
          <Field label={t('common.comment')} hint={t('membership.commentRequired')}>
            {(id) => (
              <Textarea
                id={id}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={500}
              />
            )}
          </Field>
        </div>
      )}
    </Dialog>
  );
}
