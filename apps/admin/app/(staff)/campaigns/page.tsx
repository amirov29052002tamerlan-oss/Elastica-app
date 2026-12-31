'use client';

import {
  type Campaign,
  type CampaignInput,
  campaignsAudience,
  campaignsCancel,
  campaignsCreate,
  campaignsRemove,
  campaignsSchedule,
  campaignsSend,
  campaignsTest,
  campaignsUpdate,
} from '@elastica/api-client';
import { SEGMENT_KINDS, SEGMENT_PARAMS, type SegmentKind } from '@elastica/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LinkField, linkOk } from '@/components/staff/link-field';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { unwrap } from '@/lib/api';
import { fmtDateTime, fromLocalInput } from '@/lib/format';
import { type T, useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useCampaigns } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

const TITLE_MAX = 60;
const BODY_MAX = 500;
const tone = {
  draft: 'neutral',
  scheduled: 'warning',
  sending: 'accent',
  sent: 'success',
  cancelled: 'neutral',
} as const;

const segmentText = (t: T, c: Campaign, branchName?: string) => {
  const { kind, days, visits } = c.segment;
  const extra = [
    days === undefined ? '' : `${t(`campaigns.days.${kind}`)}: ${days}`,
    visits === undefined ? '' : `${t(`campaigns.visits.${kind}`)}: ${visits}`,
    branchName ?? '',
  ].filter(Boolean);
  return { name: t(`campaigns.segment.${kind}`), extra: extra.join(' · ') };
};

/** «Рассылки»: push and in-app messages to a segment of clients who agreed to them. */
export default function CampaignsPage() {
  const t = useT();
  const { tz, branches } = useStaff();
  const list = useCampaigns();
  const [open, setOpen] = useState<{ draft: Campaign | null; copy?: Campaign } | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const viewed = list.data?.find((c) => c.id === viewId) ?? null;
  const branchName = (id: string | null) => branches.find((b) => b.id === id)?.name;

  const columns: Array<Column<Campaign>> = [
    {
      header: t('campaigns.col.title'),
      cell: (c) => (
        <span className="flex flex-col">
          <span className="font-medium">{c.titleRu}</span>
          <span className="line-clamp-1 max-w-sm text-xs text-muted">{c.bodyRu}</span>
        </span>
      ),
    },
    {
      header: t('campaigns.col.segment'),
      cell: (c) => segmentText(t, c).name,
    },
    {
      header: t('campaigns.col.status'),
      cell: (c) => <Badge tone={tone[c.status]}>{t(`campaigns.status.${c.status}`)}</Badge>,
    },
    {
      header: t('campaigns.col.when'),
      cell: (c) => {
        const at = c.finishedAt ?? c.startedAt ?? c.scheduledAt ?? c.createdAt;
        return <span className="whitespace-nowrap">{fmtDateTime(at, tz)}</span>;
      },
    },
    { header: t('campaigns.col.sent'), cell: (c) => (c.startedAt ? c.stats.sent : '—') },
    { header: t('campaigns.col.opened'), cell: (c) => (c.startedAt ? c.stats.opened : '—') },
  ];

  return (
    <>
      <PageHeader
        title={t('campaigns.title')}
        actions={
          <Button onClick={() => setOpen({ draft: null })}>
            <Plus className="size-4" /> {t('campaigns.new')}
          </Button>
        }
      >
        <p className="mt-1 text-sm text-muted">{t('campaigns.subtitle')}</p>
      </PageHeader>
      {list.isLoading ? (
        <SkeletonRows />
      ) : !list.data?.length ? (
        <EmptyState title={t('campaigns.empty')} />
      ) : (
        <DataTable
          columns={columns}
          data={list.data}
          rowKey={(c) => c.id}
          onRowClick={(c) => (c.status === 'draft' ? setOpen({ draft: c }) : setViewId(c.id))}
        />
      )}
      {open ? (
        <Editor
          key={open.draft?.id ?? open.copy?.id ?? 'new'}
          draft={open.draft}
          copy={open.copy}
          onClose={() => setOpen(null)}
          onStarted={(id) => {
            setOpen(null);
            setViewId(id);
          }}
        />
      ) : null}
      <Details
        campaign={viewed}
        branchName={branchName(viewed?.branchId ?? null)}
        onClose={() => setViewId(null)}
        onCopy={(c) => {
          setViewId(null);
          setOpen({ draft: null, copy: c });
        }}
      />
    </>
  );
}

/** Value that settles after typing stops, so the audience is not counted on every key. */
function useDebounced<V>(value: V, ms = 400): V {
  const json = JSON.stringify(value);
  const [v, setV] = useState(json);
  useEffect(() => {
    const id = setTimeout(() => setV(json), ms);
    return () => clearTimeout(id);
  }, [json, ms]);
  return JSON.parse(v) as V;
}

function Editor({
  draft,
  copy,
  onClose,
  onStarted,
}: {
  draft: Campaign | null;
  copy?: Campaign;
  onClose: () => void;
  onStarted: (id: string) => void;
}) {
  const t = useT();
  const toast = useToast();
  const { tz, branches } = useStaff();
  const src = draft ?? copy;
  const [id, setId] = useState(draft?.id ?? null);
  const [f, setF] = useState(() => {
    const kind: SegmentKind = src?.segment.kind ?? 'sleeping';
    return {
      titleRu: src?.titleRu ?? '',
      titleKk: src?.titleKk ?? '',
      bodyRu: src?.bodyRu ?? '',
      bodyKk: src?.bodyKk ?? '',
      link: src?.link ?? 'app:schedule',
      kind,
      days: String(src?.segment.days ?? SEGMENT_PARAMS[kind].days ?? ''),
      visits: String(src?.segment.visits ?? SEGMENT_PARAMS[kind].visits ?? ''),
      branchId: src?.branchId ?? '',
    };
  });
  const [confirm, setConfirm] = useState(false);
  const [at, setAt] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  const uses = SEGMENT_PARAMS[f.kind];
  const inRange = (v: string, max: number) => /^\d+$/.test(v) && +v >= 1 && +v <= max;
  const segmentOk =
    (uses.days === undefined || inRange(f.days, 365)) &&
    (uses.visits === undefined || inRange(f.visits, 50));
  const segment = {
    kind: f.kind,
    ...(uses.days === undefined ? {} : { days: Number(f.days) }),
    ...(uses.visits === undefined ? {} : { visits: Number(f.visits) }),
  };
  const query = useDebounced({ segment, branchId: f.branchId || null, ok: segmentOk });
  const audience = useQuery({
    queryKey: [...qk.campaigns, 'audience', query],
    queryFn: () => unwrap(campaignsAudience({ segment: query.segment, branchId: query.branchId })),
    enabled: query.ok,
    placeholderData: keepPreviousData,
  });
  const a = segmentOk ? audience.data : undefined;

  const valid =
    segmentOk &&
    linkOk(f.link) &&
    [f.titleRu, f.titleKk, f.bodyRu, f.bodyKk].every((s) => s.trim());
  const body = (): CampaignInput => ({
    titleRu: f.titleRu.trim(),
    titleKk: f.titleKk.trim(),
    bodyRu: f.bodyRu.trim(),
    bodyKk: f.bodyKk.trim(),
    link: f.link || null,
    segment,
    branchId: f.branchId || null,
  });
  const store = async () => {
    const c = id
      ? await unwrap(campaignsUpdate(id, body()))
      : await unwrap(campaignsCreate(body()));
    setId(c.id);
    return c.id;
  };
  const invalidate = [qk.campaigns];
  const save = useMutate(store, { invalidate, done: 'campaigns.saved', onSuccess: onClose });
  const test = useMutate(async () => unwrap(campaignsTest(await store())), {
    invalidate,
    onSuccess: (r) =>
      r.devices ? toast(t('campaigns.testDone')) : toast(t('campaigns.testNone'), 'error'),
  });
  const send = useMutate(async () => unwrap(campaignsSend(await store())), {
    invalidate,
    done: 'campaigns.started',
    onSuccess: (c) => onStarted(c.id),
  });
  const schedule = useMutate(
    async () => unwrap(campaignsSchedule(await store(), { at: fromLocalInput(at, tz) })),
    { invalidate, done: 'campaigns.scheduledDone', onSuccess: (c) => onStarted(c.id) },
  );
  const remove = useMutate(() => unwrap(campaignsRemove(id!)), {
    invalidate,
    done: 'campaigns.deleted',
    onSuccess: onClose,
  });
  const busy = [save, test, send, schedule, remove].some((m) => m.isPending);
  const past = !!at && Date.parse(fromLocalInput(at, tz)) < Date.now();

  if (confirm)
    return (
      <Dialog
        open
        onClose={() => setConfirm(false)}
        title={t('campaigns.confirmTitle')}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              {t('common.back')}
            </Button>
            <Button
              variant="outline"
              disabled={!at || past || busy}
              onClick={() => schedule.mutate(undefined)}
            >
              {t('campaigns.later')}
            </Button>
            <Button
              data-testid="campaign-send-now"
              disabled={!!at || busy}
              onClick={() => send.mutate(undefined)}
            >
              {t('campaigns.sendNow')}
            </Button>
          </>
        }
      >
        <p className="mb-4 text-sm">
          {t('campaigns.confirmBody', { title: f.titleRu.trim(), n: a?.consented ?? 0 })}
        </p>
        <Field
          label={t('campaigns.at')}
          hint={t('common.optional')}
          error={past ? t('campaigns.pastTime') : undefined}
        >
          {(fid) => (
            <Input
              id={fid}
              type="datetime-local"
              value={at}
              onChange={(e) => setAt(e.target.value)}
            />
          )}
        </Field>
      </Dialog>
    );

  const text = (k: 'titleRu' | 'titleKk' | 'bodyRu' | 'bodyKk') => {
    const title = k.startsWith('title');
    const max = title ? TITLE_MAX : BODY_MAX;
    return (
      <Field label={t(`campaigns.${k}`)} hint={t('campaigns.chars', { n: f[k].length, max })}>
        {(fid) =>
          title ? (
            <Input id={fid} maxLength={max} value={f[k]} onChange={set(k)} />
          ) : (
            <Textarea id={fid} maxLength={max} value={f[k]} onChange={set(k)} />
          )
        }
      </Field>
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title={draft ? draft.titleRu : t('campaigns.new')}
      footer={
        <>
          {draft ? (
            <Button
              variant="danger"
              className="mr-auto"
              disabled={busy}
              onClick={() => remove.mutate(undefined)}
            >
              {t('common.delete')}
            </Button>
          ) : null}
          <Button variant="ghost" disabled={!valid || busy} onClick={() => test.mutate(undefined)}>
            {t('campaigns.test')}
          </Button>
          <Button
            variant="outline"
            disabled={!valid || busy}
            onClick={() => save.mutate(undefined)}
          >
            {t('campaigns.saveDraft')}
          </Button>
          <Button disabled={!valid || !a?.consented || busy} onClick={() => setConfirm(true)}>
            {t('campaigns.toSend')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('campaigns.who')}
          hint={t(`campaigns.segmentHint.${f.kind}`)}
          className="sm:col-span-2"
        >
          {(fid) => (
            <Select
              id={fid}
              value={f.kind}
              onChange={(e) => {
                const kind = e.target.value as SegmentKind;
                const d = SEGMENT_PARAMS[kind];
                setF((p) => ({
                  ...p,
                  kind,
                  days: String(d.days ?? ''),
                  visits: String(d.visits ?? ''),
                }));
              }}
            >
              {SEGMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`campaigns.segment.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {uses.visits !== undefined ? (
          <Field label={t(`campaigns.visits.${f.kind}`)}>
            {(fid) => (
              <Input
                id={fid}
                type="number"
                min={1}
                max={50}
                value={f.visits}
                onChange={set('visits')}
              />
            )}
          </Field>
        ) : null}
        {uses.days !== undefined ? (
          <Field label={t(`campaigns.days.${f.kind}`)}>
            {(fid) => (
              <Input
                id={fid}
                type="number"
                min={1}
                max={365}
                value={f.days}
                onChange={set('days')}
              />
            )}
          </Field>
        ) : null}
        <Field label={t('campaigns.branch')} hint={t('campaigns.branchHint')}>
          {(fid) => (
            <Select id={fid} value={f.branchId} onChange={set('branchId')}>
              <option value="">{t('content.allBranches')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div
          role="status"
          data-testid="campaign-audience"
          className="rounded-xl bg-surface-muted p-4 text-sm sm:col-span-2"
        >
          {a ? (
            <>
              <p className="font-semibold">
                {t('campaigns.audience', { consented: a.consented, total: a.total })}
              </p>
              <p className="mt-1 text-muted">
                {a.consented
                  ? t('campaigns.audienceHint', { consented: a.consented, withPush: a.withPush })
                  : t('campaigns.audienceNone')}
              </p>
            </>
          ) : (
            '…'
          )}
        </div>
        {text('titleRu')}
        {text('titleKk')}
        {text('bodyRu')}
        {text('bodyKk')}
        <LinkField value={f.link} onChange={(link) => setF((p) => ({ ...p, link }))} />
        <div>
          <p className="mb-1.5 text-sm font-medium">{t('campaigns.preview')}</p>
          <Preview title={f.titleRu} body={f.bodyRu} />
        </div>
      </div>
    </Dialog>
  );
}

function Preview({ title, body }: { title: string; body: string }) {
  const t = useT();
  return (
    <div className="rounded-2xl border border-border bg-surface-muted p-3 text-sm">
      <p className="flex justify-between text-xs text-muted">
        <span>Elastica</span>
        <span>{t('campaigns.previewNow')}</span>
      </p>
      <p className="mt-1 font-semibold break-words">{title || '…'}</p>
      <p className="line-clamp-4 break-words">{body || '…'}</p>
    </div>
  );
}

function Details({
  campaign: c,
  branchName,
  onClose,
  onCopy,
}: {
  campaign: Campaign | null;
  branchName?: string;
  onClose: () => void;
  onCopy: (c: Campaign) => void;
}) {
  const t = useT();
  const { tz } = useStaff();
  const cancel = useMutate(() => unwrap(campaignsCancel(c!.id)), {
    invalidate: [qk.campaigns],
    done: 'campaigns.stopped',
  });
  if (!c) return null;
  const seg = segmentText(t, c, branchName);
  const live = c.status === 'scheduled' || c.status === 'sending';
  const s = c.stats;
  const stats: Array<[string, number]> = [
    ['audience', c.audienceSize ?? 0],
    ['sent', s.sent],
    ['opened', s.opened],
    ['withPush', s.withPush],
    ['delivered', s.delivered],
    ['pushFailed', s.pushFailed],
    ['skipped', s.skipped],
    ...(s.pending ? ([['pending', s.pending]] as Array<[string, number]>) : []),
  ];
  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title={c.titleRu}
      footer={
        <>
          {live ? (
            <Button
              variant="danger"
              className="mr-auto"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(undefined)}
            >
              {t('campaigns.stop')}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => onCopy(c)}>
            {t('campaigns.copy')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={tone[c.status]}>{t(`campaigns.status.${c.status}`)}</Badge>
          <span className="text-muted">
            {fmtDateTime(c.finishedAt ?? c.startedAt ?? c.scheduledAt ?? c.createdAt, tz)} ·{' '}
            {t('campaigns.author', { name: c.createdByName })}
          </span>
        </p>
        {c.quietUntil ? (
          <p className="rounded-xl bg-warning/10 p-3">
            {t('campaigns.quiet', { date: fmtDateTime(c.quietUntil, tz) })}
          </p>
        ) : null}
        <p>
          <span className="text-muted">{t('campaigns.who')}:</span> {seg.name}
          {seg.extra ? <span className="text-muted"> ({seg.extra})</span> : null}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Preview title={c.titleRu} body={c.bodyRu} />
          <Preview title={c.titleKk} body={c.bodyKk} />
        </div>
        {c.startedAt ? (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="campaign-stats">
              {stats.map(([k, n]) => (
                <div key={k} className="rounded-xl border border-border p-3">
                  <dt className="text-xs text-muted">{t(`campaigns.stat.${k}`)}</dt>
                  <dd className="text-xl font-semibold">{n}</dd>
                </div>
              ))}
            </dl>
            {s.skipped ? (
              <p className="text-muted">
                {t('campaigns.stat.skipped')}:{' '}
                {Object.entries(s.skippedByReason)
                  .map(([r, n]) => `${t(`campaigns.reason.${r}`)} (${n})`)
                  .join(', ')}
              </p>
            ) : null}
            {s.withPush ? (
              <p className="text-xs text-muted">{t('campaigns.deliveredHint')}</p>
            ) : null}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
