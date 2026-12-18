'use client';

import {
  type AdminOrder,
  contentAppConfig,
  type PaymentsAdminListProvider,
  type PaymentsAdminListStatus,
} from '@elastica/api-client';
import { ORDER_STATUSES, PAYMENT_PROVIDERS } from '@elastica/shared';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { OrderDialog, orderStatusTone } from '@/components/staff/order-dialog';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Checkbox, Field, Input, Select } from '@/components/ui/field';
import { Badge, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtDateTime, fmtMoney, fmtPhone } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useOrders } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

const PAGE = 25;

/** «Оплаты»: every order, online and at the front desk; flagged ones first to check. */
export default function PaymentsPage() {
  // useSearchParams needs a Suspense boundary for the static build
  return (
    <Suspense fallback={<SkeletonRows />}>
      <Payments />
    </Suspense>
  );
}

function Payments() {
  const t = useT();
  const { tz } = useStaff();
  const params = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | PaymentsAdminListStatus>('');
  const [provider, setProvider] = useState<'' | PaymentsAdminListProvider>('');
  const [onlyReview, setOnlyReview] = useState(params.get('review') === '1');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(params.get('order'));
  const config = useQuery({
    queryKey: ['app-config'],
    queryFn: () => unwrap(contentAppConfig()),
    staleTime: 5 * 60_000,
  });
  const list = useOrders({
    q: q.trim() || undefined,
    status: status || undefined,
    provider: provider || undefined,
    needsReview: onlyReview ? 'true' : undefined,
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

  const columns: Array<Column<AdminOrder>> = [
    {
      header: t('payments.number'),
      cell: (o) => (
        <span className="flex flex-col gap-1">
          <span className="font-mono text-xs">{o.number}</span>
          {o.needsReview ? <Badge tone="warning">{t('payments.review')}</Badge> : null}
        </span>
      ),
    },
    { header: t('payments.created'), cell: (o) => fmtDateTime(o.createdAt, tz) },
    {
      header: t('payments.client'),
      cell: (o) => (
        <span className="flex flex-col">
          <span>{o.clientName}</span>
          <span className="text-xs text-muted">{fmtPhone(o.clientPhone)}</span>
        </span>
      ),
    },
    { header: t('payments.type'), cell: (o) => o.membershipTypeName },
    {
      header: t('payments.amount'),
      cell: (o) => <span className="whitespace-nowrap">{fmtMoney(o.amountKzt)}</span>,
    },
    { header: t('payments.provider'), cell: (o) => t(`provider.${o.provider}`) },
    {
      header: t('payments.status'),
      cell: (o) => <Badge tone={orderStatusTone(o.status)}>{t(`orderStatus.${o.status}`)}</Badge>,
    },
  ];

  return (
    <>
      <PageHeader title={t('payments.title')}>
        <p className="mt-1 text-sm text-muted">
          {t('payments.subtitle', {
            provider: config.data ? t(`provider.${config.data.paymentProvider}`) : '—',
          })}
        </p>
      </PageHeader>
      <div className="mb-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('payments.search')}>
          {(id) => (
            <Input id={id} type="search" value={q} onChange={(e) => reset(setQ)(e.target.value)} />
          )}
        </Field>
        <Field label={t('payments.status')}>
          {(id) => (
            <Select
              id={id}
              value={status}
              onChange={(e) => reset(setStatus)(e.target.value as typeof status)}
            >
              <option value="">{t('payments.all')}</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`orderStatus.${s}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('payments.provider')}>
          {(id) => (
            <Select
              id={id}
              value={provider}
              onChange={(e) => reset(setProvider)(e.target.value as typeof provider)}
            >
              <option value="">{t('payments.all')}</option>
              {PAYMENT_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {t(`provider.${p}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="pb-3">
          <Checkbox
            label={t('payments.onlyReview')}
            checked={onlyReview}
            onChange={(e) => reset(setOnlyReview)(e.target.checked)}
          />
        </div>
      </div>
      {list.isLoading ? (
        <SkeletonRows />
      ) : !list.data?.items.length ? (
        <EmptyState title={t('payments.empty')} />
      ) : (
        <DataTable
          columns={columns}
          data={list.data.items}
          rowKey={(o) => o.id}
          onRowClick={(o) => setOpenId(o.id)}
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
      <OrderDialog id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
