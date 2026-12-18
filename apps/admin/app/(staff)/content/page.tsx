'use client';

import {
  type AdminBanner,
  type LegalVersion,
  contentAdminCreateBanner,
  contentAdminDeleteBanner,
  contentAdminPublishLegal,
  contentAdminUpdateBanner,
} from '@elastica/api-client';
import { LEGAL_KINDS } from '@elastica/shared';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ImageUpload } from '@/components/staff/image-upload';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, Card, EmptyState, PageHeader, SkeletonRows, Tabs } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtDate, fmtDateTime, fromLocalInput, toLocalInput } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useBanners, useLegal } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

type LegalKind = (typeof LEGAL_KINDS)[number];

export default function ContentPage() {
  const t = useT();
  const [tab, setTab] = useState<'banners' | 'legal'>('banners');
  return (
    <>
      <PageHeader title={t('content.title')} />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'banners', label: t('content.banners') },
          { value: 'legal', label: t('content.legal') },
        ]}
      />
      {tab === 'banners' ? <Banners /> : <Legal />}
    </>
  );
}

function bannerState(b: AdminBanner, now: number): 'live' | 'scheduled' | 'ended' {
  if (b.endsAt && Date.parse(b.endsAt) < now) return 'ended';
  if (b.startsAt && Date.parse(b.startsAt) > now) return 'scheduled';
  return 'live';
}

function Banners() {
  const t = useT();
  const { tz, branches } = useStaff();
  const list = useBanners();
  const [editing, setEditing] = useState<AdminBanner | 'new' | null>(null);
  const now = Date.now();
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setEditing('new')}>
          <Plus className="size-4" /> {t('content.newBanner')}
        </Button>
      </div>
      {list.isLoading ? (
        <SkeletonRows />
      ) : !list.data?.length ? (
        <EmptyState title={t('content.noBanners')} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.data.map((b) => {
            const st = bannerState(b, now);
            return (
              <button key={b.id} type="button" onClick={() => setEditing(b)} className="text-left">
                <Card className="overflow-hidden p-0 hover:border-accent">
                  <img
                    src={b.imageUrl}
                    alt=""
                    className="aspect-[2/1] w-full bg-surface-muted object-cover"
                  />
                  <div className="p-4">
                    <p className="flex items-center justify-between gap-2 font-semibold">
                      {b.titleRu}
                      <Badge
                        tone={
                          st === 'live' ? 'success' : st === 'scheduled' ? 'warning' : 'neutral'
                        }
                      >
                        {t(`content.state.${st}`)}
                      </Badge>
                    </p>
                    <p className="text-xs text-muted">
                      {b.branchId
                        ? (branches.find((x) => x.id === b.branchId)?.name ?? '—')
                        : t('content.allBranches')}
                      {b.startsAt
                        ? ` · ${t('content.from', { date: fmtDate(b.startsAt, tz) })}`
                        : ''}
                      {b.endsAt ? ` · ${t('content.to', { date: fmtDate(b.endsAt, tz) })}` : ''}
                    </p>
                  </div>
                </Card>
              </button>
            );
          })}
        </div>
      )}
      <BannerDialog value={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function BannerDialog({
  value,
  onClose,
}: {
  value: AdminBanner | 'new' | null;
  onClose: () => void;
}) {
  const t = useT();
  const { tz, branches } = useStaff();
  const cur = value && value !== 'new' ? value : null;
  const init = () => ({
    branchId: cur?.branchId ?? '',
    titleRu: cur?.titleRu ?? '',
    titleKk: cur?.titleKk ?? '',
    imageUrl: cur?.imageUrl ?? null,
    link: cur?.link ?? '',
    startsAt: cur?.startsAt ? toLocalInput(cur.startsAt, tz) : '',
    endsAt: cur?.endsAt ? toLocalInput(cur.endsAt, tz) : '',
    sort: String(cur?.sort ?? 0),
  });
  const [f, setF] = useState(init);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setF(init()), [value]);
  const txt = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }));
  const body = () => ({
    branchId: f.branchId || null,
    titleRu: f.titleRu.trim(),
    titleKk: f.titleKk.trim(),
    imageUrl: f.imageUrl!,
    link: f.link.trim() || null,
    startsAt: f.startsAt ? fromLocalInput(f.startsAt, tz) : null,
    endsAt: f.endsAt ? fromLocalInput(f.endsAt, tz) : null,
    sort: Number(f.sort) || 0,
  });
  const save = useMutate(
    () =>
      cur
        ? unwrap(contentAdminUpdateBanner(cur.id, body()))
        : unwrap(contentAdminCreateBanner(body())),
    { invalidate: [qk.banners], done: 'content.saved', onSuccess: onClose },
  );
  const del = useMutate(() => unwrap(contentAdminDeleteBanner(cur!.id)), {
    invalidate: [qk.banners],
    done: 'content.deleted',
    onSuccess: onClose,
  });
  const valid =
    f.titleRu.trim() &&
    f.titleKk.trim() &&
    f.imageUrl &&
    (!f.startsAt || !f.endsAt || f.startsAt < f.endsAt);
  return (
    <Dialog
      open={value !== null}
      onClose={onClose}
      wide
      title={cur ? cur.titleRu : t('content.newBanner')}
      footer={
        <>
          {cur ? (
            <Button
              variant="danger"
              className="mr-auto"
              disabled={del.isPending}
              onClick={() => del.mutate(undefined)}
            >
              {t('common.delete')}
            </Button>
          ) : null}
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
        <Field label={t('content.titleRu')}>
          {(id) => <Input id={id} value={f.titleRu} onChange={txt('titleRu')} />}
        </Field>
        <Field label={t('content.titleKk')}>
          {(id) => <Input id={id} value={f.titleKk} onChange={txt('titleKk')} />}
        </Field>
        <div className="sm:col-span-2">
          <ImageUpload
            kind="banner"
            label={t('content.image')}
            value={f.imageUrl}
            onChange={(v) => setF((p) => ({ ...p, imageUrl: v }))}
          />
        </div>
        <Field label={t('content.link')} hint={t('common.optional')}>
          {(id) => <Input id={id} value={f.link} onChange={txt('link')} placeholder="https://" />}
        </Field>
        <Field label={t('nav.branch')}>
          {(id) => (
            <Select id={id} value={f.branchId} onChange={txt('branchId')}>
              <option value="">{t('content.allBranches')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('content.startsAt')} hint={t('common.optional')}>
          {(id) => (
            <Input id={id} type="datetime-local" value={f.startsAt} onChange={txt('startsAt')} />
          )}
        </Field>
        <Field label={t('content.endsAt')} hint={t('common.optional')}>
          {(id) => (
            <Input id={id} type="datetime-local" value={f.endsAt} onChange={txt('endsAt')} />
          )}
        </Field>
        <Field label={t('directory.sort')}>
          {(id) => <Input id={id} type="number" min={0} value={f.sort} onChange={txt('sort')} />}
        </Field>
      </div>
    </Dialog>
  );
}

function Legal() {
  const t = useT();
  const { tz, isOwner } = useStaff();
  const list = useLegal();
  const [editing, setEditing] = useState<LegalKind | null>(null);
  const [history, setHistory] = useState<LegalKind | null>(null);
  const latest = (k: LegalKind) => list.data?.find((v) => v.kind === k);
  if (list.isLoading) return <SkeletonRows />;
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2">
        {LEGAL_KINDS.map((k) => {
          const v = latest(k);
          const count = list.data?.filter((x) => x.kind === k).length ?? 0;
          return (
            <Card key={k}>
              <h3 className="font-semibold">{t(`legal.${k}`)}</h3>
              <p className="mt-1 text-sm text-muted">
                {v
                  ? t('content.version', {
                      v: v.version,
                      date: fmtDate(v.publishedAt ?? v.createdAt, tz),
                    })
                  : t('content.notPublished')}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {isOwner ? (
                  <Button size="sm" onClick={() => setEditing(k)}>
                    {v ? t('content.newVersion') : t('content.publish')}
                  </Button>
                ) : null}
                {count ? (
                  <Button size="sm" variant="outline" onClick={() => setHistory(k)}>
                    {t('content.history', { n: count })}
                  </Button>
                ) : null}
              </div>
            </Card>
          );
        })}
      </div>
      <p className="mt-4 text-sm text-muted">{t('content.legalNote')}</p>
      <LegalDialog
        kind={editing}
        current={editing ? latest(editing) : undefined}
        onClose={() => setEditing(null)}
      />
      <Dialog
        open={!!history}
        onClose={() => setHistory(null)}
        wide
        title={history ? t(`legal.${history}`) : ''}
      >
        <ul className="flex flex-col divide-y divide-border">
          {(list.data ?? [])
            .filter((v) => v.kind === history)
            .map((v) => (
              <li key={v.id} className="py-3">
                <p className="text-sm font-medium">
                  {v.version} · {fmtDateTime(v.publishedAt ?? v.createdAt, tz)}
                </p>
                <details className="text-sm text-muted">
                  <summary className="cursor-pointer">{t('content.showText')}</summary>
                  <p className="mt-2 whitespace-pre-wrap">{v.bodyRu}</p>
                </details>
              </li>
            ))}
        </ul>
      </Dialog>
    </>
  );
}

function LegalDialog({
  kind,
  current,
  onClose,
}: {
  kind: LegalKind | null;
  current?: LegalVersion;
  onClose: () => void;
}) {
  const t = useT();
  const [ru, setRu] = useState('');
  const [kk, setKk] = useState('');
  useEffect(() => {
    setRu(current?.bodyRu ?? '');
    setKk(current?.bodyKk ?? '');
  }, [kind, current]);
  const save = useMutate(
    () => unwrap(contentAdminPublishLegal({ kind: kind!, bodyRu: ru.trim(), bodyKk: kk.trim() })),
    {
      invalidate: [qk.legal],
      done: 'content.published',
      onSuccess: onClose,
    },
  );
  return (
    <Dialog
      open={!!kind}
      onClose={onClose}
      wide
      title={kind ? t(`legal.${kind}`) : ''}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!ru.trim() || !kk.trim() || save.isPending}
            onClick={() => save.mutate(undefined)}
          >
            {t('content.publish')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="rounded-xl bg-warning/10 p-3 text-sm">{t('content.publishWarning')}</p>
        <Field label={t('content.textRu')}>
          {(id) => (
            <Textarea
              id={id}
              value={ru}
              onChange={(e) => setRu(e.target.value)}
              className="min-h-48"
            />
          )}
        </Field>
        <Field label={t('content.textKk')}>
          {(id) => (
            <Textarea
              id={id}
              value={kk}
              onChange={(e) => setKk(e.target.value)}
              className="min-h-48"
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
