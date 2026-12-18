'use client';

import {
  type AdminMembershipType,
  type MembershipTypeInput,
  membershipsAdminCreateType,
  membershipsAdminReorder,
  membershipsAdminUpdateType,
} from '@elastica/api-client';
import { BADGES } from '@elastica/shared';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Card, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtMoney } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useClassTypes, useTypes } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

export default function CatalogPage() {
  const t = useT();
  const { isOwner } = useStaff();
  const types = useTypes();
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<AdminMembershipType | 'new' | null>(null);
  const list = (types.data ?? []).filter((x) => showArchived || !x.isArchived);
  const reorder = useMutate((ids: string[]) => unwrap(membershipsAdminReorder({ ids })), {
    invalidate: [qk.types],
  });
  const archive = useMutate(
    (x: AdminMembershipType) =>
      unwrap(membershipsAdminUpdateType(x.id, { isArchived: !x.isArchived })),
    { invalidate: [qk.types], done: 'catalog.saved' },
  );
  const move = (i: number, dir: -1 | 1) => {
    const ids = list.map((x) => x.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    reorder.mutate(ids);
  };

  return (
    <>
      <PageHeader
        title={t('catalog.title')}
        actions={
          isOwner ? (
            <Button onClick={() => setEditing('new')}>
              <Plus className="size-4" /> {t('catalog.new')}
            </Button>
          ) : null
        }
      >
        {!isOwner ? <p className="mt-1 text-sm text-muted">{t('catalog.ownerOnly')}</p> : null}
      </PageHeader>
      <Checkbox
        className="mb-4"
        label={t('catalog.showArchived')}
        checked={showArchived}
        onChange={(e) => setShowArchived(e.target.checked)}
      />
      {types.isLoading ? (
        <SkeletonRows />
      ) : list.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <div className="flex flex-col gap-3">
          {list.map((x, i) => (
            <Card
              key={x.id}
              className="flex flex-wrap items-center gap-4 p-4"
              data-testid="type-row"
            >
              {isOwner ? (
                <div className="flex flex-col">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('catalog.up')}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('catalog.down')}
                    disabled={i === list.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown className="size-4" />
                  </Button>
                </div>
              ) : null}
              <div className="min-w-48 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {x.nameRu}
                  {x.badge ? <Badge tone="accent">{t(`catalog.badge.${x.badge}`)}</Badge> : null}
                  {x.isTrial ? <Badge>{t('catalog.trial')}</Badge> : null}
                  {!x.isOnlineSale ? <Badge>{t('catalog.offline')}</Badge> : null}
                  {x.isArchived ? <Badge tone="danger">{t('catalog.archived')}</Badge> : null}
                </p>
                <p className="text-sm text-muted">
                  {x.visitsCount ? t('sale.visits', { n: x.visitsCount }) : t('sale.unlimited')} ·{' '}
                  {t('sale.validity', { n: x.validityDays })} ·{' '}
                  {t('catalog.freeze', { n: x.freezeDaysAllowed })}
                  {x.activation === 'on_first_visit' ? ` · ${t('sale.onFirstVisit')}` : ''}
                </p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold">{fmtMoney(x.priceKzt)}</p>
                {x.pricePerVisitKzt ? (
                  <p className="text-xs text-muted">
                    {t('catalog.perVisit', { price: fmtMoney(x.pricePerVisitKzt) })}
                  </p>
                ) : null}
                <p className="text-xs text-muted">{t('catalog.sold', { n: x.soldCount })}</p>
              </div>
              {isOwner ? (
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => setEditing(x)}>
                    {t('common.edit')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => archive.mutate(x)}>
                    {x.isArchived ? t('catalog.restore') : t('catalog.archive')}
                  </Button>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
      <TypeDialog value={editing} onClose={() => setEditing(null)} />
    </>
  );
}

type Form = {
  nameRu: string;
  nameKk: string;
  descriptionRu: string;
  descriptionKk: string;
  unlimited: boolean;
  visitsCount: string;
  validityDays: string;
  priceKzt: string;
  maxPerDay: string;
  maxPerWeek: string;
  freezeDaysAllowed: string;
  activation: 'on_purchase' | 'on_first_visit';
  isOnlineSale: boolean;
  kaspiPayUrl: string;
  isTrial: boolean;
  badge: '' | (typeof BADGES)[number];
  classTypeIds: string[];
};

const empty: Form = {
  nameRu: '',
  nameKk: '',
  descriptionRu: '',
  descriptionKk: '',
  unlimited: false,
  visitsCount: '8',
  validityDays: '30',
  priceKzt: '',
  maxPerDay: '',
  maxPerWeek: '',
  freezeDaysAllowed: '7',
  activation: 'on_purchase',
  isOnlineSale: true,
  kaspiPayUrl: '',
  isTrial: false,
  badge: '',
  classTypeIds: [],
};

const intOrNull = (s: string) => (s.trim() === '' ? null : Number(s));

function TypeDialog({
  value,
  onClose,
}: {
  value: AdminMembershipType | 'new' | null;
  onClose: () => void;
}) {
  const t = useT();
  const classTypes = useClassTypes();
  const [f, setF] = useState<Form>(empty);
  useEffect(() => {
    if (value === 'new')
      setF({
        ...empty,
        classTypeIds: (classTypes.data ?? []).filter((c) => !c.isArchived).map((c) => c.id),
      });
    else if (value)
      setF({
        nameRu: value.nameRu,
        nameKk: value.nameKk,
        descriptionRu: value.descriptionRu ?? '',
        descriptionKk: value.descriptionKk ?? '',
        unlimited: value.visitsCount === null,
        visitsCount: String(value.visitsCount ?? ''),
        validityDays: String(value.validityDays),
        priceKzt: String(value.priceKzt),
        maxPerDay: value.maxPerDay ? String(value.maxPerDay) : '',
        maxPerWeek: value.maxPerWeek ? String(value.maxPerWeek) : '',
        freezeDaysAllowed: String(value.freezeDaysAllowed),
        activation: value.activation,
        isOnlineSale: value.isOnlineSale,
        kaspiPayUrl: value.kaspiPayUrl ?? '',
        isTrial: value.isTrial,
        badge: (value.badge ?? '') as Form['badge'],
        classTypeIds: value.classTypeIds,
      });
    // classTypes only seeds a new type
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const body = (): MembershipTypeInput => ({
    nameRu: f.nameRu.trim(),
    nameKk: f.nameKk.trim(),
    descriptionRu: f.descriptionRu.trim() || null,
    descriptionKk: f.descriptionKk.trim() || null,
    visitsCount: f.unlimited ? null : Number(f.visitsCount),
    validityDays: Number(f.validityDays),
    priceKzt: Number(f.priceKzt),
    maxPerDay: intOrNull(f.maxPerDay),
    maxPerWeek: intOrNull(f.maxPerWeek),
    freezeDaysAllowed: Number(f.freezeDaysAllowed || 0),
    activation: f.activation,
    isOnlineSale: f.isOnlineSale,
    kaspiPayUrl: f.kaspiPayUrl.trim() || null,
    isTrial: f.isTrial,
    badge: f.badge || null,
    classTypeIds: f.classTypeIds,
  });
  const save = useMutate(
    () =>
      value === 'new'
        ? unwrap(membershipsAdminCreateType(body()))
        : unwrap(membershipsAdminUpdateType((value as AdminMembershipType).id, body())),
    { invalidate: [qk.types], done: 'catalog.saved', onSuccess: onClose },
  );
  const posInt = (s: string) => /^\d+$/.test(s) && Number(s) > 0;
  const valid =
    f.nameRu.trim() &&
    f.nameKk.trim() &&
    (f.unlimited || posInt(f.visitsCount)) &&
    posInt(f.validityDays) &&
    /^\d+$/.test(f.priceKzt) &&
    f.classTypeIds.length > 0;
  const set =
    <K extends keyof Form>(k: K) =>
    (v: Form[K]) =>
      setF((p) => ({ ...p, [k]: v }));
  const txt = (k: keyof Form) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Dialog
      open={value !== null}
      onClose={onClose}
      wide
      title={value === 'new' ? t('catalog.new') : t('catalog.editTitle')}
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
        <Field label={t('catalog.nameRu')}>
          {(id) => <Input id={id} value={f.nameRu} onChange={txt('nameRu')} />}
        </Field>
        <Field label={t('catalog.nameKk')}>
          {(id) => <Input id={id} value={f.nameKk} onChange={txt('nameKk')} />}
        </Field>
        <Field label={t('catalog.descriptionRu')} hint={t('common.optional')}>
          {(id) => <Textarea id={id} value={f.descriptionRu} onChange={txt('descriptionRu')} />}
        </Field>
        <Field label={t('catalog.descriptionKk')} hint={t('common.optional')}>
          {(id) => <Textarea id={id} value={f.descriptionKk} onChange={txt('descriptionKk')} />}
        </Field>
        <div className="flex flex-col gap-1.5">
          <Field label={t('catalog.visits')}>
            {(id) => (
              <Input
                id={id}
                type="number"
                min={1}
                disabled={f.unlimited}
                value={f.unlimited ? '' : f.visitsCount}
                onChange={txt('visitsCount')}
              />
            )}
          </Field>
          <Checkbox
            label={t('sale.unlimited')}
            checked={f.unlimited}
            onChange={(e) => set('unlimited')(e.target.checked)}
          />
        </div>
        <Field label={t('catalog.validity')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={1}
              value={f.validityDays}
              onChange={txt('validityDays')}
            />
          )}
        </Field>
        <Field label={t('catalog.price')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={0}
              step={100}
              value={f.priceKzt}
              onChange={txt('priceKzt')}
            />
          )}
        </Field>
        <Field label={t('catalog.freezeDays')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={0}
              value={f.freezeDaysAllowed}
              onChange={txt('freezeDaysAllowed')}
            />
          )}
        </Field>
        <Field label={t('catalog.maxPerDay')} hint={t('common.optional')}>
          {(id) => (
            <Input id={id} type="number" min={1} value={f.maxPerDay} onChange={txt('maxPerDay')} />
          )}
        </Field>
        <Field label={t('catalog.maxPerWeek')} hint={t('common.optional')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={1}
              value={f.maxPerWeek}
              onChange={txt('maxPerWeek')}
            />
          )}
        </Field>
        <Field label={t('catalog.activation')}>
          {(id) => (
            <Select
              id={id}
              value={f.activation}
              onChange={(e) => set('activation')(e.target.value as Form['activation'])}
            >
              <option value="on_purchase">{t('catalog.onPurchase')}</option>
              <option value="on_first_visit">{t('sale.onFirstVisit')}</option>
            </Select>
          )}
        </Field>
        <Field label={t('catalog.badgeLabel')}>
          {(id) => (
            <Select
              id={id}
              value={f.badge}
              onChange={(e) => set('badge')(e.target.value as Form['badge'])}
            >
              <option value="">—</option>
              {BADGES.map((b) => (
                <option key={b} value={b}>
                  {t(`catalog.badge.${b}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="sm:col-span-2">
          <Field label={t('catalog.kaspiPayUrl')} hint={t('catalog.kaspiPayUrlHint')}>
            {(id) => (
              <Input
                id={id}
                type="url"
                inputMode="url"
                placeholder="https://pay.kaspi.kz/pay/…"
                value={f.kaspiPayUrl}
                onChange={(e) => set('kaspiPayUrl')(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-wrap gap-4 sm:col-span-2">
          <Checkbox
            label={t('catalog.onlineSale')}
            checked={f.isOnlineSale}
            onChange={(e) => set('isOnlineSale')(e.target.checked)}
          />
          <Checkbox
            label={t('catalog.trial')}
            checked={f.isTrial}
            onChange={(e) => set('isTrial')(e.target.checked)}
          />
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-sm font-medium">{t('catalog.classTypes')}</legend>
          <div className="flex flex-wrap gap-x-4">
            {(classTypes.data ?? [])
              .filter((c) => !c.isArchived || f.classTypeIds.includes(c.id))
              .map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.nameRu}
                  checked={f.classTypeIds.includes(c.id)}
                  onChange={(e) =>
                    set('classTypeIds')(
                      e.target.checked
                        ? [...f.classTypeIds, c.id]
                        : f.classTypeIds.filter((x) => x !== c.id),
                    )
                  }
                />
              ))}
          </div>
        </fieldset>
      </div>
    </Dialog>
  );
}
