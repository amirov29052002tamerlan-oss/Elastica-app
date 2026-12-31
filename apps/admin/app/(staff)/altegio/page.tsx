'use client';

import {
  altegioAdminApply,
  altegioAdminCheck,
  altegioAdminDryRun,
  altegioAdminPush,
  altegioAdminReconcile,
  altegioAdminRetry,
  altegioAdminSetMode,
  type AltegioCheck,
  type AltegioMismatch,
  type AltegioRun,
  type AltegioStatus,
  type AltegioTask,
} from '@elastica/api-client';
import { ALTEGIO_IMPORT_ENTITIES, ALTEGIO_MODES, type AltegioMode } from '@elastica/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select } from '@/components/ui/field';
import { Badge, Card, EmptyState, PageHeader, SkeletonRows, Tabs } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { fmtDateTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useAltegioStatus, useAltegioTasks } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

/**
 * «Altegio» (CLAUDE.md «Интеграция с Altegio»): connection and mode, import with a dry run,
 * the nightly reconciliation and the mirror queue. The owner changes the mode and imports;
 * admins check, reconcile and retry.
 */
export default function AltegioPage() {
  const t = useT();
  const status = useAltegioStatus();
  const s = status.data;
  return (
    <>
      <PageHeader title={t('altegio.title')}>
        <p className="mt-1 max-w-2xl text-sm text-muted">{t('altegio.subtitle')}</p>
      </PageHeader>
      {!s ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="flex flex-col gap-4">
          <Connection s={s} />
          <ImportCard s={s} />
          <ReconcileCard s={s} />
          <QueueCard s={s} />
        </div>
      )}
    </>
  );
}

function Section({
  title,
  hint,
  actions,
  children,
}: {
  title: string;
  hint?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {hint ? <p className="mt-1 max-w-2xl text-sm text-muted">{hint}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </Card>
  );
}

function RunLine({ run }: { run: AltegioRun | null }) {
  const t = useT();
  const { tz } = useStaff();
  if (!run) return <p className="text-sm text-muted">{t('altegio.never')}</p>;
  const tone = run.status === 'done' ? 'success' : run.status === 'failed' ? 'danger' : 'warning';
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <Badge tone={tone}>{t(`altegio.runStatus.${run.status}`)}</Badge>
      <span>{fmtDateTime(run.startedAt, tz)}</span>
      {run.startedByName ? <span className="text-muted">· {run.startedByName}</span> : null}
      {run.error ? <span className="text-danger">· {run.error}</span> : null}
    </p>
  );
}

// ---------- connection ----------

function Connection({ s }: { s: AltegioStatus }) {
  const t = useT();
  const { isOwner } = useStaff();
  const [mode, setMode] = useState<AltegioMode>(s.mode);
  const [check, setCheck] = useState<AltegioCheck | null>(null);
  const save = useMutate(() => unwrap(altegioAdminSetMode({ mode })), {
    invalidate: [qk.altegio],
    done: 'altegio.modeSaved',
  });
  const test = useMutate(() => unwrap(altegioAdminCheck()), { onSuccess: setCheck });
  const creds = Object.entries(s.credentials) as Array<
    [keyof AltegioStatus['credentials'], boolean]
  >;
  return (
    <Section
      title={t('altegio.connection')}
      hint={t('altegio.connectionHint')}
      actions={
        <Button variant="outline" onClick={() => test.mutate(undefined)} disabled={test.isPending}>
          {t('altegio.check')}
        </Button>
      }
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <div>
          <p className="mb-2 text-sm font-medium">{t('altegio.secrets')}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {creds.map(([k, ok]) => (
              <li key={k} className="flex items-center gap-2">
                <Badge tone={ok ? 'success' : 'warning'}>
                  {ok ? t('altegio.set') : t('altegio.missing')}
                </Badge>
                {t(`altegio.cred.${k}`)}
              </li>
            ))}
          </ul>
          {!s.configured ? (
            <p className="mt-2 text-xs text-muted">{t('altegio.secretsHint')}</p>
          ) : null}
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">{t('altegio.locations')}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {s.branches.map((b) => (
              <li key={b.id} className="flex items-center gap-2">
                <Badge tone={b.locationId ? 'success' : 'neutral'}>{b.locationId ?? '—'}</Badge>
                {b.name}
              </li>
            ))}
          </ul>
          <Link href="/directory" className="mt-2 inline-block text-xs text-accent underline">
            {t('altegio.locationsHint')}
          </Link>
        </div>
        <div>
          <Field label={t('altegio.mode')} hint={t(`altegio.modeHint.${mode}`)}>
            {(id) => (
              <Select
                id={id}
                value={mode}
                disabled={!isOwner}
                onChange={(e) => setMode(e.target.value as AltegioMode)}
              >
                {ALTEGIO_MODES.map((m) => (
                  <option key={m} value={m}>
                    {t(`settings.option.${m}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {isOwner && mode !== s.mode ? (
            <Button
              className="mt-3"
              onClick={() => save.mutate(undefined)}
              disabled={save.isPending}
            >
              {t('altegio.saveMode')}
            </Button>
          ) : null}
        </div>
      </div>
      {check ? (
        <ul
          className="mt-4 flex flex-col gap-1 border-t border-border pt-3 text-sm"
          aria-live="polite"
        >
          {check.checks.map((c) => (
            <li key={c.name} className="flex items-center gap-2">
              <Badge tone={c.ok ? 'success' : 'danger'}>{c.ok ? 'OK' : t('altegio.fail')}</Badge>
              <span>
                {c.name.startsWith('location:')
                  ? c.name.slice(9)
                  : t(`altegio.checkName.${c.name}`)}
              </span>
              {c.error ? <span className="text-xs text-muted">{c.error}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

// ---------- import ----------

function ImportCard({ s }: { s: AltegioStatus }) {
  const t = useT();
  const { isOwner } = useStaff();
  const [confirm, setConfirm] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const busy = !!s.running;
  const dry = s.lastDryRun;
  const report = dry?.status === 'done' ? dry.import : null;
  const applied = s.lastImport;
  const start = useMutate(() => unwrap(altegioAdminDryRun()), { invalidate: [qk.altegio] });
  const apply = useMutate(() => unwrap(altegioAdminApply({ dryRunId: dry!.id })), {
    invalidate: [qk.altegio],
    onSuccess: () => setConfirm(false),
  });
  const canApply = isOwner && !busy && s.mode === 'import' && !!report;
  const problems = report?.problems ?? [];
  return (
    <Section
      title={t('altegio.import')}
      hint={t('altegio.importHint')}
      actions={
        isOwner ? (
          <>
            <Button
              variant="outline"
              onClick={() => start.mutate(undefined)}
              disabled={!s.configured || busy || start.isPending}
            >
              {t('altegio.dryRun')}
            </Button>
            <Button onClick={() => setConfirm(true)} disabled={!canApply}>
              {t('altegio.apply')}
            </Button>
          </>
        ) : null
      }
    >
      {busy && s.running?.kind === 'import' ? (
        <p className="mb-3 text-sm" aria-live="polite">
          <Badge tone="warning">{t('altegio.runStatus.running')}</Badge>{' '}
          {s.running.dryRun ? t('altegio.dryRunRunning') : t('altegio.importRunning')}
        </p>
      ) : null}
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <div>
          <p className="text-xs text-muted">{t('altegio.lastDryRun')}</p>
          <RunLine run={dry} />
        </div>
        <div>
          <p className="text-xs text-muted">{t('altegio.lastImport')}</p>
          <RunLine run={applied} />
          {applied?.import?.changedSinceDryRun ? (
            <p className="mt-1 text-xs text-warning">{t('altegio.changedSinceDryRun')}</p>
          ) : null}
        </div>
      </div>
      {s.mode !== 'import' && isOwner ? (
        <p className="mb-3 text-xs text-muted">{t('altegio.applyNeedsImportMode')}</p>
      ) : null}
      {report ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-2 pr-3 font-medium">{t('altegio.entity')}</th>
                  {(['total', 'created', 'linked', 'updated', 'unchanged', 'skipped'] as const).map(
                    (c) => (
                      <th key={c} className="px-2 py-2 text-right font-medium">
                        {t(`altegio.count.${c}`)}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {ALTEGIO_IMPORT_ENTITIES.map((e) => {
                  const c = report.counts[e];
                  return (
                    <tr key={e} className="border-t border-border">
                      <td className="py-2 pr-3">{t(`altegio.entityName.${e}`)}</td>
                      {(
                        ['total', 'created', 'linked', 'updated', 'unchanged', 'skipped'] as const
                      ).map((k) => (
                        <td key={k} className="px-2 py-2 text-right tabular-nums">
                          {c?.[k] ?? 0}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowProblems((v) => !v)}
              disabled={!problems.length}
            >
              {t('altegio.problems', { n: report.problemsTotal })}
            </Button>
            {problems.length ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  downloadCsv(
                    'altegio-import.csv',
                    [
                      t('altegio.entity'),
                      'Altegio ID',
                      t('altegio.problem'),
                      t('altegio.label'),
                      t('altegio.detail'),
                    ],
                    problems.map((p) => [
                      t(`altegio.entityName.${p.entity}`),
                      p.altegioId,
                      t(`altegio.problemCode.${p.code}`),
                      p.label ?? '',
                      p.detail ?? '',
                    ]),
                  )
                }
              >
                {t('altegio.csv')}
              </Button>
            ) : null}
          </div>
          {showProblems ? (
            <ul className="mt-2 flex max-h-80 flex-col gap-1 overflow-y-auto text-sm">
              {problems.map((p, i) => (
                <li key={i} className="flex flex-wrap gap-2 border-t border-border py-1.5">
                  <Badge>{t(`altegio.entityName.${p.entity}`)}</Badge>
                  <span>{t(`altegio.problemCode.${p.code}`)}</span>
                  {p.label ? <span className="text-muted">{p.label}</span> : null}
                  <span className="text-xs text-muted">#{p.altegioId}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <EmptyState title={t('altegio.noDryRun')} />
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('altegio.applyTitle')}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => apply.mutate(undefined)} disabled={apply.isPending}>
              {t('altegio.apply')}
            </Button>
          </>
        }
      >
        <p className="text-sm">{t('altegio.applyText')}</p>
      </Dialog>
    </Section>
  );
}

// ---------- reconciliation ----------

const PUSHABLE = new Set<AltegioMismatch['field']>(['balance', 'expires', 'frozen']);

function ReconcileCard({ s }: { s: AltegioStatus }) {
  const t = useT();
  const run = s.lastReconcile;
  const r = run?.status === 'done' ? run.reconcile : null;
  const start = useMutate(() => unwrap(altegioAdminReconcile()), { invalidate: [qk.altegio] });
  const push = useMutate((membershipId: string) => unwrap(altegioAdminPush({ membershipId })), {
    done: 'altegio.pushed',
  });
  const columns: Array<Column<AltegioMismatch>> = [
    {
      header: t('altegio.client'),
      cell: (m) =>
        m.clientId ? (
          <Link href={`/clients/${m.clientId}`} className="underline">
            {m.clientName ?? '—'}
          </Link>
        ) : (
          '—'
        ),
    },
    { header: t('altegio.type'), cell: (m) => m.typeName ?? '—' },
    {
      header: t('altegio.field'),
      cell: (m) => <Badge tone="warning">{t(`altegio.mismatch.${m.field}`)}</Badge>,
    },
    { header: t('altegio.ours'), cell: (m) => m.ours ?? '—' },
    { header: t('altegio.theirs'), cell: (m) => m.theirs ?? '—' },
    {
      header: '',
      cell: (m) =>
        m.membershipId && PUSHABLE.has(m.field) ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => push.mutate(m.membershipId!)}
            disabled={push.isPending}
          >
            {t('altegio.push')}
          </Button>
        ) : null,
    },
  ];
  return (
    <Section
      title={t('altegio.reconcile')}
      hint={t('altegio.reconcileHint', { time: s.reconcileTime })}
      actions={
        <Button
          variant="outline"
          onClick={() => start.mutate(undefined)}
          disabled={!s.configured || !!s.running || start.isPending}
        >
          {t('altegio.reconcileNow')}
        </Button>
      }
    >
      <RunLine run={run} />
      {r ? (
        <>
          <p className="my-3 flex items-baseline gap-2">
            <span
              className={`text-3xl font-bold ${r.matchedPercent === 100 ? 'text-success' : 'text-warning'}`}
            >
              {r.matchedPercent}%
            </span>
            <span className="text-sm text-muted">
              {t('altegio.matched', { matched: r.matched, total: r.total })}
            </span>
          </p>
          {r.mismatches.length ? (
            <>
              <DataTable
                columns={columns}
                data={r.mismatches}
                rowKey={(m) => `${m.field}:${m.membershipId ?? m.altegioId}`}
              />
              <Button
                className="mt-2"
                variant="ghost"
                size="sm"
                onClick={() =>
                  downloadCsv(
                    'altegio-reconcile.csv',
                    [
                      t('altegio.client'),
                      t('altegio.type'),
                      t('altegio.field'),
                      t('altegio.ours'),
                      t('altegio.theirs'),
                      'Altegio ID',
                    ],
                    r.mismatches.map((m) => [
                      m.clientName ?? '',
                      m.typeName ?? '',
                      t(`altegio.mismatch.${m.field}`),
                      m.ours ?? '',
                      m.theirs ?? '',
                      m.altegioId ?? '',
                    ]),
                  )
                }
              >
                {t('altegio.csv')}
              </Button>
            </>
          ) : (
            <p className="text-sm text-success">{t('altegio.allMatch')}</p>
          )}
        </>
      ) : null}
    </Section>
  );
}

// ---------- queue ----------

function QueueCard({ s }: { s: AltegioStatus }) {
  const t = useT();
  const { tz } = useStaff();
  const [tab, setTab] = useState<'failed' | 'pending' | 'sent' | 'skipped'>('failed');
  const tasks = useAltegioTasks({ status: tab, pageSize: 25 });
  const retry = useMutate((ids: string[] | undefined) => unwrap(altegioAdminRetry({ ids })), {
    invalidate: [qk.altegio],
    done: 'altegio.retried',
  });
  const columns: Array<Column<AltegioTask>> = [
    { header: t('altegio.when'), cell: (x) => fmtDateTime(x.updatedAt, tz) },
    { header: t('altegio.what'), cell: (x) => t(`altegio.taskEntity.${x.entity}`) },
    { header: t('altegio.attempts'), cell: (x) => x.attempts },
    { header: t('altegio.outcome'), cell: (x) => x.lastError ?? x.result ?? '—' },
    {
      header: '',
      cell: (x) =>
        x.status === 'failed' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => retry.mutate([x.id])}
            disabled={retry.isPending}
          >
            {t('altegio.retry')}
          </Button>
        ) : null,
    },
  ];
  return (
    <Section
      title={t('altegio.queue')}
      hint={t('altegio.queueHint')}
      actions={
        s.tasks.failed ? (
          <Button
            variant="outline"
            onClick={() => retry.mutate(undefined)}
            disabled={retry.isPending}
          >
            {t('altegio.retryAll', { n: s.tasks.failed })}
          </Button>
        ) : null
      }
    >
      <p className="mb-3 flex flex-wrap gap-2 text-sm">
        <Badge tone={s.tasks.failed ? 'danger' : 'neutral'}>
          {t('altegio.taskCount.failed', { n: s.tasks.failed })}
        </Badge>
        <Badge>{t('altegio.taskCount.pending', { n: s.tasks.pending + s.tasks.processing })}</Badge>
        <Badge tone="success">{t('altegio.taskCount.sent', { n: s.tasks.sentLastDay })}</Badge>
      </p>
      <Tabs
        value={tab}
        onChange={setTab}
        items={(['failed', 'pending', 'sent', 'skipped'] as const).map((v) => ({
          value: v,
          label: t(`altegio.taskStatus.${v}`),
        }))}
      />
      {tasks.isLoading ? (
        <SkeletonRows rows={3} />
      ) : (
        <DataTable
          columns={columns}
          data={tasks.data?.items ?? []}
          rowKey={(x) => x.id}
          empty={<EmptyState title={t('altegio.noTasks')} />}
        />
      )}
    </Section>
  );
}
