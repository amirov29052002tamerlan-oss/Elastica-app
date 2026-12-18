'use client';

import {
  type AdminOrderDetail,
  paymentsAdminConfirm,
  paymentsAdminRefund,
  paymentsAdminResolveReview,
} from '@elastica/api-client';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/field';
import { Badge, SkeletonRows } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { unwrap } from '@/lib/api';
import { fmtDateTime, fmtMoney, fmtPhone } from '@/lib/format';
import { type T, useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useOrder } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

type Action = 'confirm' | 'resolve' | 'refund' | null;

/** Studio sales are paid on the spot: only online orders can be confirmed by hand. */
const ONLINE = new Set(['mock', 'kaspi_manual', 'kaspi_direct', 'kaspi_integrator']);

export const orderStatusTone = (s: string) =>
  s === 'paid' ? 'success' : s === 'pending' ? 'warning' : s === 'refunded' ? 'danger' : 'neutral';

/** A translation if there is one, else the raw code. */
const label = (t: T, key: string, raw: string) => {
  const s = t(key);
  return s === key ? raw : s;
};

/**
 * One order: data, membership, raw payment events, and the actions «Оплачено» (admin),
 * «Проверено» (admin) and «Возврат» (owner).
 */
export function OrderDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useT();
  const { tz, isOwner } = useStaff();
  const order = useOrder(id);
  const [action, setAction] = useState<Action>(null);
  useEffect(() => setAction(null), [id]);
  const o = order.data;

  return (
    <Dialog
      open={!!id}
      onClose={onClose}
      wide
      title={o ? t('payments.detailTitle', { number: o.number }) : t('payments.number')}
      footer={
        // while an action form is open, its own buttons are the only ones
        o && !action ? (
          <>
            {o.needsReview ? (
              <Button variant="outline" onClick={() => setAction('resolve')}>
                {t('payments.resolve')}
              </Button>
            ) : null}
            {o.status !== 'paid' && o.status !== 'refunded' && ONLINE.has(o.provider) ? (
              <Button data-testid="order-confirm" onClick={() => setAction('confirm')}>
                {t('payments.confirm')}
              </Button>
            ) : null}
            {o.status === 'paid' && isOwner ? (
              <Button
                data-testid="order-refund"
                variant="outline"
                onClick={() => setAction('refund')}
              >
                {t('payments.refund')}
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {!o ? (
        <SkeletonRows rows={4} />
      ) : action ? (
        <ActionForm o={o} action={action} onDone={() => setAction(null)} />
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={orderStatusTone(o.status)}>{t(`orderStatus.${o.status}`)}</Badge>
            {o.needsReview && o.reviewReason ? (
              <Badge tone="warning">{t(`payments.reviewReason.${o.reviewReason}`)}</Badge>
            ) : null}
            {o.cancelReason ? (
              <span className="text-muted">
                {label(t, `payments.cancelReason.${o.cancelReason}`, o.cancelReason)}
              </span>
            ) : null}
          </div>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
            <dt className="text-muted">{t('payments.client')}</dt>
            <dd>
              <a className="underline" href={`/clients/${o.userId}`}>
                {o.clientName}
              </a>{' '}
              <span className="text-muted">{fmtPhone(o.clientPhone)}</span>
            </dd>
            <dt className="text-muted">{t('payments.type')}</dt>
            <dd>{o.membershipTypeName}</dd>
            <dt className="text-muted">{t('payments.amount')}</dt>
            <dd className="font-semibold">{fmtMoney(o.amountKzt)}</dd>
            <dt className="text-muted">{t('payments.provider')}</dt>
            <dd>{t(`provider.${o.provider}`)}</dd>
            <dt className="text-muted">{t('payments.created')}</dt>
            <dd>{fmtDateTime(o.createdAt, tz)}</dd>
            {o.status === 'pending' ? (
              <>
                <dt className="text-muted">{t('payments.expires')}</dt>
                <dd>{fmtDateTime(o.expiresAt, tz)}</dd>
              </>
            ) : null}
            {o.paidAt ? (
              <>
                <dt className="text-muted">{t('payments.paid')}</dt>
                <dd>{fmtDateTime(o.paidAt, tz)}</dd>
              </>
            ) : null}
            {o.soldByName ? (
              <>
                <dt className="text-muted">{t('payments.soldBy')}</dt>
                <dd>{o.soldByName}</dd>
              </>
            ) : null}
            {o.membership ? (
              <>
                <dt className="text-muted">{t('payments.membership')}</dt>
                <dd>
                  {t(`membershipStatus.${o.membership.status}`)}
                  {o.membership.visitsTotal !== null
                    ? ` · ${t('payments.visitsLeft', {
                        left: o.membership.visitsLeft ?? 0,
                        total: o.membership.visitsTotal,
                      })}`
                    : ''}
                </dd>
              </>
            ) : null}
            {o.refundedAmountKzt !== null && o.refundedAt ? (
              <>
                <dt className="text-muted">{t('payments.refund')}</dt>
                <dd>
                  {t('payments.refundedAmount', {
                    amount: fmtMoney(o.refundedAmountKzt),
                    when: fmtDateTime(o.refundedAt, tz),
                  })}
                </dd>
              </>
            ) : null}
            {o.paymentUrl ? (
              <>
                <dt className="text-muted">{t('payments.paymentUrl')}</dt>
                <dd className="font-mono text-xs break-all">{o.paymentUrl}</dd>
              </>
            ) : null}
          </dl>
          <section>
            <h3 className="mb-2 font-semibold">{t('payments.events')}</h3>
            {!o.events.length ? (
              <p className="text-muted">{t('payments.noEvents')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {o.events.map((e) => (
                  <li key={e.id} className="rounded-xl border border-border p-3">
                    <details>
                      <summary className="flex cursor-pointer flex-wrap gap-x-3 text-xs">
                        <span className="text-muted">{fmtDateTime(e.receivedAt, tz)}</span>
                        <span className={e.signatureOk ? 'text-success' : 'text-danger'}>
                          {t(e.signatureOk ? 'payments.signatureOk' : 'payments.signatureBad')}
                        </span>
                        <span className="font-mono">{e.result ?? '—'}</span>
                      </summary>
                      <pre className="mt-2 overflow-x-auto text-xs">
                        {JSON.stringify(e.rawPayload, null, 2)}
                      </pre>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}

function ActionForm({
  o,
  action,
  onDone,
}: {
  o: AdminOrderDetail;
  action: Exclude<Action, null>;
  onDone: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [comment, setComment] = useState('');
  const [amount, setAmount] = useState(String(o.amountKzt));
  const invalidate = [qk.orders, qk.order(o.id), qk.client(o.userId)];
  const ok = comment.trim().length >= 3;
  const n = Number(amount);
  const amountOk = Number.isInteger(n) && n >= 1 && n <= o.amountKzt;
  const manualRefund = !ONLINE.has(o.provider) || o.provider === 'kaspi_manual';

  const run = useMutate(
    async (): Promise<unknown> => {
      const body = { comment: comment.trim() };
      if (action === 'confirm') return unwrap(paymentsAdminConfirm(o.id, body));
      if (action === 'resolve') return unwrap(paymentsAdminResolveReview(o.id, body));
      return unwrap(
        paymentsAdminRefund(o.id, { ...body, amountKzt: n === o.amountKzt ? undefined : n }),
      );
    },
    {
      invalidate,
      onSuccess: (r) => {
        if (action === 'refund')
          toast(
            t(
              (r as { manualRefund: boolean }).manualRefund
                ? 'payments.refundDoneManual'
                : 'payments.refundDone',
            ),
          );
        else toast(t(action === 'confirm' ? 'payments.confirmed' : 'payments.resolved'));
        onDone();
      },
    },
  );

  const title = {
    confirm: t('payments.confirmTitle'),
    resolve: t('payments.resolveTitle'),
    refund: t('payments.refundTitle', { number: o.number }),
  }[action];
  const hint = {
    confirm: t('payments.confirmHint', { amount: fmtMoney(o.amountKzt), number: o.number }),
    resolve: t('payments.resolveHint'),
    refund: t('payments.refundHint'),
  }[action];

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="text-sm text-muted">{hint}</p>
      {action === 'refund' ? (
        <>
          <Field label={t('payments.refundAmount')}>
            {(id) => (
              <Input
                id={id}
                type="number"
                min={1}
                max={o.amountKzt}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="max-w-48"
              />
            )}
          </Field>
          {manualRefund ? (
            <p className="rounded-xl bg-warning/15 p-3 text-sm text-warning">
              {t('payments.refundManual', { amount: amountOk ? fmtMoney(n) : '—' })}
            </p>
          ) : null}
        </>
      ) : null}
      <Field label={t('payments.comment')} hint={t('payments.commentHint')}>
        {(id) => (
          <Textarea
            id={id}
            data-testid="order-action-comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={500}
          />
        )}
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button
          data-testid="order-action-submit"
          variant={action === 'refund' ? 'danger' : 'default'}
          disabled={!ok || (action === 'refund' && !amountOk) || run.isPending}
          onClick={() => run.mutate(undefined)}
        >
          {action === 'refund'
            ? t('payments.refund')
            : action === 'confirm'
              ? t('payments.confirm')
              : t('payments.resolve')}
        </Button>
      </div>
    </div>
  );
}
