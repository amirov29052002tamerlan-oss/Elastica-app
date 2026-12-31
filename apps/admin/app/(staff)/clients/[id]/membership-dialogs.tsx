'use client';

import {
  type Membership,
  type StudioSaleMethod,
  membershipsAdjust,
  membershipsAdminCancel,
  membershipsAdminExtend,
  membershipsAdminFreeze,
  membershipsAdminUnfreeze,
  salesSell,
} from '@elastica/api-client';
import { STUDIO_PAYMENT_METHODS } from '@elastica/shared';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { unwrap } from '@/lib/api';
import { fmtDate, fmtMoney } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useHistory, useTypes } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';
import { cn } from '@/lib/utils';

export type MembershipAction = 'adjust' | 'freeze' | 'unfreeze' | 'extend' | 'cancel' | 'history';

const randomKey = () => crypto.randomUUID();

/** Sale at the front desk. The Idempotency-Key lives as long as the dialog: a double tap sells once. */
export function SellDialog({
  open,
  onClose,
  userId,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
}) {
  const t = useT();
  const { branch } = useStaff();
  const types = useTypes();
  const [typeId, setTypeId] = useState('');
  const [method, setMethod] = useState<StudioSaleMethod>('cash');
  const [comment, setComment] = useState('');
  const [key, setKey] = useState(randomKey);
  useEffect(() => {
    if (open) {
      setKey(randomKey());
      setTypeId('');
      setComment('');
    }
  }, [open]);
  const type = types.data?.find((x) => x.id === typeId);
  const sell = useMutate(
    () =>
      unwrap(
        salesSell(
          { userId, typeId, method, branchId: branch?.id, comment: comment.trim() || undefined },
          { headers: { 'Idempotency-Key': key } },
        ),
      ),
    { invalidate: [qk.client(userId), qk.clients], done: 'sale.done', onSuccess: onClose },
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('sale.title')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!type || sell.isPending} onClick={() => sell.mutate(undefined)}>
            {type ? t('sale.confirm', { price: fmtMoney(type.priceKzt) }) : t('sale.title')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t('sale.type')}>
          {(id) => (
            <Select id={id} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              <option value="">—</option>
              {(types.data ?? [])
                .filter((x) => !x.isArchived)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nameRu} · {fmtMoney(x.priceKzt)}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        {type ? (
          <p className="rounded-xl bg-surface-muted p-3 text-sm">
            {type.visitsCount ? t('sale.visits', { n: type.visitsCount }) : t('sale.unlimited')} ·{' '}
            {t('sale.validity', { n: type.validityDays })}
            {type.activation === 'on_first_visit' ? ` · ${t('sale.onFirstVisit')}` : ''}
          </p>
        ) : null}
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t('sale.method')}</legend>
          <div className="flex flex-wrap gap-2">
            {STUDIO_PAYMENT_METHODS.map((m) => (
              <label
                key={m}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm',
                  method === m ? 'border-accent bg-accent/10 font-medium' : 'border-border',
                )}
              >
                <input
                  type="radio"
                  name="method"
                  className="sr-only"
                  checked={method === m}
                  onChange={() => setMethod(m)}
                />
                {t(`provider.${m}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label={t('common.comment')} hint={t('common.optional')}>
          {(id) => (
            <Input
              id={id}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={500}
            />
          )}
        </Field>
        <p className="text-xs text-muted">{t('sale.priceNote')}</p>
      </div>
    </Dialog>
  );
}

/** Adjust, freeze, unfreeze, extend, cancel (owner) and the ledger of one membership. */
export function MembershipActionDialog({
  membership,
  action,
  onClose,
  userId,
}: {
  membership: Membership | null;
  action: MembershipAction | null;
  onClose: () => void;
  userId: string;
}) {
  const t = useT();
  const { tz } = useStaff();
  const [delta, setDelta] = useState('1');
  const [days, setDays] = useState('7');
  const [comment, setComment] = useState('');
  useEffect(() => {
    setDelta('1');
    setDays(
      action === 'extend'
        ? '7'
        : String(
            Math.max(
              1,
              Math.min(
                7,
                membership ? membership.freezeDaysAllowed - membership.freezeDaysUsed : 7,
              ),
            ),
          ),
    );
    setComment('');
  }, [action, membership]);
  const m = membership;
  const history = useHistory(action === 'history' ? (m?.id ?? null) : null);
  const invalidate = [qk.client(userId), qk.history(m?.id ?? '')];
  const run = useMutate(
    async (): Promise<unknown> => {
      const c = comment.trim();
      switch (action) {
        case 'adjust':
          return unwrap(membershipsAdjust(m!.id, { deltaVisits: Number(delta), comment: c }));
        case 'freeze':
          return unwrap(membershipsAdminFreeze(m!.id, { days: Number(days), comment: c }));
        case 'unfreeze':
          return unwrap(membershipsAdminUnfreeze(m!.id, { comment: c }));
        case 'extend':
          return unwrap(membershipsAdminExtend(m!.id, { days: Number(days), comment: c }));
        case 'cancel':
          return unwrap(membershipsAdminCancel(m!.id, { comment: c }));
        default:
          return null;
      }
    },
    { invalidate, done: `membership.done.${action}`, onSuccess: onClose },
  );
  if (!m || !action)
    return (
      <Dialog open={false} onClose={onClose} title="">
        {null}
      </Dialog>
    );

  const commentOk = comment.trim().length >= 3;
  const deltaOk = Number.isInteger(Number(delta)) && Number(delta) !== 0;
  const daysOk = Number.isInteger(Number(days)) && Number(days) >= 1;
  const valid =
    commentOk &&
    (action === 'adjust' ? deltaOk : true) &&
    (action === 'freeze' || action === 'extend' ? daysOk : true);
  const after = m.visitsLeft !== null && deltaOk ? m.visitsLeft + Number(delta) : null;

  return (
    <Dialog
      open
      onClose={onClose}
      wide={action === 'history'}
      title={`${t(`membership.action.${action}`)} · ${m.nameRu}`}
      footer={
        action === 'history' ? (
          <Button variant="outline" onClick={onClose}>
            {t('common.close')}
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={action === 'cancel' ? 'danger' : 'default'}
              disabled={!valid || run.isPending}
              onClick={() => run.mutate(undefined)}
            >
              {t(`membership.action.${action}`)}
            </Button>
          </>
        )
      }
    >
      {action === 'history' ? (
        <ul className="flex flex-col divide-y divide-border text-sm">
          {(history.data ?? []).map((h) => (
            <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
              <span>
                <span className="font-medium">{t(`ledger.${h.op}`)}</span>
                {h.session
                  ? ` · ${h.session.classTypeNameRu} ${fmtDate(h.session.startsAt, tz)}`
                  : ''}
                {h.comment ? <span className="block text-xs text-muted">{h.comment}</span> : null}
              </span>
              <span className="flex items-center gap-3 text-xs text-muted">
                {h.deltaVisits ? (
                  <span
                    className={cn(
                      'text-sm font-semibold',
                      h.deltaVisits > 0 ? 'text-success' : 'text-danger',
                    )}
                  >
                    {h.deltaVisits > 0 ? `+${h.deltaVisits}` : h.deltaVisits}
                  </span>
                ) : null}
                {h.deltaDays ? <span>{t('membership.days', { n: h.deltaDays })}</span> : null}
                {fmtDate(h.createdAt, tz)}
              </span>
            </li>
          ))}
          {!history.isLoading && !history.data?.length ? (
            <li className="py-4 text-muted">{t('common.empty')}</li>
          ) : null}
        </ul>
      ) : (
        <div className="flex flex-col gap-4">
          {action === 'adjust' ? (
            <Field
              label={t('membership.delta')}
              hint={after !== null ? t('membership.after', { n: after }) : undefined}
            >
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  step={1}
                  value={delta}
                  onChange={(e) => setDelta(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          {action === 'freeze' || action === 'extend' ? (
            <Field
              label={t('membership.daysLabel')}
              hint={
                action === 'freeze'
                  ? t('membership.freezeLeft', { n: m.freezeDaysAllowed - m.freezeDaysUsed })
                  : undefined
              }
            >
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  min={1}
                  max={365}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          {action === 'cancel' ? (
            <p className="text-sm text-danger">{t('membership.cancelText')}</p>
          ) : null}
          <Field label={t('common.comment')} hint={t('membership.commentRequired')}>
            {(id) => (
              <Textarea
                id={id}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={500}
                required
              />
            )}
          </Field>
        </div>
      )}
    </Dialog>
  );
}
