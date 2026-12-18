'use client';

import { type ClientRow, clientsAdminCreate } from '@elastica/api-client';
import { normalizePhone } from '@elastica/shared';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';
import { Badge, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { errorCode, errorDetails, unwrap } from '@/lib/api';
import { fmtDate, fmtPhone, fullName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useClients } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

const PAGE = 25;

export default function ClientsPage() {
  const t = useT();
  const router = useRouter();
  const { tz } = useStaff();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => {
      setDebounced(q.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(id);
  }, [q]);
  const list = useClients({ q: debounced || undefined, page, pageSize: PAGE });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE));

  const columns: Array<Column<ClientRow>> = [
    {
      header: t('clients.name'),
      cell: (r) => (
        <span className="flex items-center gap-2 font-medium">
          {fullName(r)}
          {r.isBlocked ? <Badge tone="danger">{t('clients.blocked')}</Badge> : null}
          {r.roles.some((x) => x !== 'client') ? <Badge>{t('clients.staff')}</Badge> : null}
        </span>
      ),
    },
    {
      header: t('clients.phone'),
      cell: (r) => <span className="whitespace-nowrap">{fmtPhone(r.phone)}</span>,
    },
    {
      header: t('clients.memberships'),
      cell: (r) =>
        r.activeMemberships ? (
          <Badge tone="success">{r.activeMemberships}</Badge>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      header: t('clients.lastVisit'),
      cell: (r) => (r.lastVisitAt ? fmtDate(r.lastVisitAt, tz) : '—'),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('clients.title')}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {t('clients.new')}
          </Button>
        }
      />
      <Input
        type="search"
        className="mb-4 max-w-md"
        placeholder={t('clients.searchPlaceholder')}
        aria-label={t('clients.search')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus
      />
      {list.isLoading ? (
        <SkeletonRows />
      ) : (
        <DataTable
          columns={columns}
          data={list.data?.items ?? []}
          rowKey={(r) => r.id}
          onRowClick={(r) => router.push(`/clients/${r.id}`)}
          empty={t('clients.notFound')}
        />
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
          <span>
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
      <NewClientDialog
        open={open}
        onClose={() => setOpen(false)}
        onCreated={(id) => router.push(`/clients/${id}`)}
        initial={q}
      />
    </>
  );
}

function NewClientDialog({
  open,
  onClose,
  onCreated,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
  initial: string;
}) {
  const t = useT();
  const [f, setF] = useState({ phone: '', firstName: '', lastName: '', birthDate: '' });
  const [error, setError] = useState<{ text: string; userId?: string } | null>(null);
  useEffect(() => {
    if (open) {
      setError(null);
      setF({
        phone: normalizePhone(initial) ? initial : '',
        firstName: '',
        lastName: '',
        birthDate: '',
      });
    }
  }, [open, initial]);
  const phone = normalizePhone(f.phone);
  const create = useMutate(
    () =>
      unwrap(
        clientsAdminCreate({
          phone: phone!,
          firstName: f.firstName.trim(),
          lastName: f.lastName.trim(),
          birthDate: f.birthDate || null,
        }),
      ),
    {
      invalidate: [qk.clients],
      done: 'clients.created',
      silentError: true,
      onSuccess: (c) => onCreated(c.id),
    },
  );
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('clients.new')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!phone || !f.firstName.trim() || !f.lastName.trim() || create.isPending}
            onClick={() =>
              create.mutate(undefined, {
                onError: (err) =>
                  setError({
                    text: t(`errors.${errorCode(err)}`),
                    userId: (errorDetails(err)?.userId as string | undefined) ?? undefined,
                  }),
              })
            }
          >
            {t('common.create')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('clients.phone')}
          className="sm:col-span-2"
          error={f.phone && !phone ? t('login.badPhone') : undefined}
        >
          {(id) => (
            <Input
              id={id}
              type="tel"
              placeholder="+7 707 123 45 67"
              value={f.phone}
              onChange={set('phone')}
              autoFocus
            />
          )}
        </Field>
        <Field label={t('clients.firstName')}>
          {(id) => <Input id={id} value={f.firstName} onChange={set('firstName')} />}
        </Field>
        <Field label={t('clients.lastName')}>
          {(id) => <Input id={id} value={f.lastName} onChange={set('lastName')} />}
        </Field>
        <Field label={t('clients.birthDate')} hint={t('common.optional')}>
          {(id) => <Input id={id} type="date" value={f.birthDate} onChange={set('birthDate')} />}
        </Field>
      </div>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error.text}{' '}
          {error.userId ? (
            <a className="underline" href={`/clients/${error.userId}`}>
              {t('clients.openExisting')}
            </a>
          ) : null}
        </p>
      ) : null}
      <p className="mt-4 text-xs text-muted">{t('clients.consentNote')}</p>
    </Dialog>
  );
}
