'use client';

import {
  type AdminBranch,
  type AdminClassType,
  type AdminGoal,
  type AdminRoom,
  type AdminTrainer,
  directoryCreateBranch,
  directoryCreateClassType,
  directoryCreateGoal,
  directoryCreateRoom,
  directoryCreateTrainer,
  directoryUpdateBranch,
  directoryUpdateClassType,
  directoryUpdateGoal,
  directoryUpdateRoom,
  directoryUpdateTrainer,
} from '@elastica/api-client';
import { normalizePhone } from '@elastica/shared';
import { Plus } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { ImageUpload } from '@/components/staff/image-upload';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge, EmptyState, PageHeader, SkeletonRows, Tabs } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtPhone, fullName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import {
  qk,
  useBranches,
  useClassTypes,
  useGoals,
  useRooms,
  useTrainers,
} from '@/lib/staff/queries';
import { branchesKey, useStaff } from '@/lib/staff/session';

type TabKey = 'classTypes' | 'trainers' | 'rooms' | 'goals' | 'branches';

export default function DirectoryPage() {
  const t = useT();
  const { isOwner } = useStaff();
  const [tab, setTab] = useState<TabKey>('classTypes');
  const [editing, setEditing] = useState<unknown | 'new' | null>(null);
  useEffect(() => setEditing(null), [tab]);
  return (
    <>
      <PageHeader
        title={t('directory.title')}
        actions={
          isOwner ? (
            <Button onClick={() => setEditing('new')}>
              <Plus className="size-4" /> {t('common.add')}
            </Button>
          ) : null
        }
      >
        {!isOwner ? <p className="mt-1 text-sm text-muted">{t('catalog.ownerOnly')}</p> : null}
      </PageHeader>
      <Tabs
        value={tab}
        onChange={setTab}
        items={(['classTypes', 'trainers', 'rooms', 'goals', 'branches'] as const).map((v) => ({
          value: v,
          label: t(`directory.${v}`),
        }))}
      />
      {tab === 'classTypes' ? (
        <ClassTypes
          onEdit={isOwner ? setEditing : undefined}
          editing={editing as AdminClassType | 'new' | null}
          close={() => setEditing(null)}
        />
      ) : null}
      {tab === 'trainers' ? (
        <Trainers
          onEdit={isOwner ? setEditing : undefined}
          editing={editing as AdminTrainer | 'new' | null}
          close={() => setEditing(null)}
        />
      ) : null}
      {tab === 'rooms' ? (
        <Rooms
          onEdit={isOwner ? setEditing : undefined}
          editing={editing as AdminRoom | 'new' | null}
          close={() => setEditing(null)}
        />
      ) : null}
      {tab === 'goals' ? (
        <Goals
          onEdit={isOwner ? setEditing : undefined}
          editing={editing as AdminGoal | 'new' | null}
          close={() => setEditing(null)}
        />
      ) : null}
      {tab === 'branches' ? (
        <Branches
          onEdit={isOwner ? setEditing : undefined}
          editing={editing as AdminBranch | 'new' | null}
          close={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}

interface TabProps<T> {
  onEdit?: (x: T) => void;
  editing: T | 'new' | null;
  close: () => void;
}

function List<T extends { id: string }>({
  loading,
  rows,
  columns,
  onEdit,
}: {
  loading: boolean;
  rows: T[] | undefined;
  columns: Array<Column<T>>;
  onEdit?: (x: T) => void;
}) {
  const t = useT();
  if (loading) return <SkeletonRows />;
  if (!rows?.length) return <EmptyState title={t('common.empty')} />;
  return <DataTable columns={columns} data={rows} rowKey={(r) => r.id} onRowClick={onEdit} />;
}

const active = (t: (k: string) => string, on: boolean) =>
  on ? (
    <Badge tone="success">{t('directory.active')}</Badge>
  ) : (
    <Badge>{t('directory.hidden')}</Badge>
  );

function FormDialog({
  open,
  title,
  onClose,
  onSave,
  valid,
  pending,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onSave: () => void;
  valid: boolean;
  pending: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!valid || pending} onClick={onSave}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Dialog>
  );
}

/** Small form state: a record of strings/booleans/arrays reset whenever the dialog opens. */
function useForm<F extends Record<string, unknown>>(open: unknown, init: () => F) {
  const [f, setF] = useState<F>(init);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setF(init()), [open]);
  const txt = (k: keyof F) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }));
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((p) => ({ ...p, [k]: v }));
  return { f, txt, set };
}

const nul = (s: string) => (s.trim() ? s.trim() : null);

// ---------- class types ----------

function ClassTypes({ onEdit, editing, close }: TabProps<AdminClassType>) {
  const t = useT();
  const list = useClassTypes();
  const goals = useGoals();
  const cur = editing && editing !== 'new' ? editing : null;
  const { f, txt, set } = useForm(editing, () => ({
    nameRu: cur?.nameRu ?? '',
    nameKk: cur?.nameKk ?? '',
    descriptionRu: cur?.descriptionRu ?? '',
    descriptionKk: cur?.descriptionKk ?? '',
    whatToBringRu: cur?.whatToBringRu ?? '',
    whatToBringKk: cur?.whatToBringKk ?? '',
    color: cur?.color ?? '#C98B9B',
    imageUrl: cur?.imageUrl ?? null,
    level: cur?.level ?? '',
    goalIds: cur?.goalIds ?? [],
    isArchived: cur?.isArchived ?? false,
  }));
  const body = {
    nameRu: f.nameRu.trim(),
    nameKk: f.nameKk.trim(),
    descriptionRu: nul(f.descriptionRu),
    descriptionKk: nul(f.descriptionKk),
    whatToBringRu: nul(f.whatToBringRu),
    whatToBringKk: nul(f.whatToBringKk),
    color: f.color,
    imageUrl: f.imageUrl,
    level: nul(f.level),
    goalIds: f.goalIds,
  };
  const save = useMutate(
    () =>
      cur
        ? unwrap(directoryUpdateClassType(cur.id, { ...body, isArchived: f.isArchived }))
        : unwrap(directoryCreateClassType(body)),
    { invalidate: [qk.classTypes], done: 'directory.saved', onSuccess: close },
  );
  const columns: Array<Column<AdminClassType>> = [
    {
      header: t('directory.name'),
      cell: (r) => (
        <span className="flex items-center gap-2 font-medium">
          <span className="size-3 rounded-full" style={{ background: r.color }} aria-hidden />
          {r.nameRu}
        </span>
      ),
    },
    { header: t('schedule.level'), cell: (r) => r.level ?? '—' },
    {
      header: t('directory.goals'),
      cell: (r) =>
        r.goalIds
          .map((g) => goals.data?.find((x) => x.id === g)?.nameRu)
          .filter(Boolean)
          .join(', ') || '—',
    },
    { header: '', cell: (r) => active(t, !r.isArchived) },
  ];
  return (
    <>
      <List loading={list.isLoading} rows={list.data} columns={columns} onEdit={onEdit} />
      <FormDialog
        open={editing !== null}
        title={cur ? cur.nameRu : t('directory.newClassType')}
        onClose={close}
        onSave={() => save.mutate(undefined)}
        valid={!!(body.nameRu && body.nameKk && /^#[0-9a-fA-F]{6}$/.test(f.color))}
        pending={save.isPending}
      >
        <Field label={t('catalog.nameRu')}>
          {(id) => <Input id={id} value={f.nameRu} onChange={txt('nameRu')} />}
        </Field>
        <Field label={t('catalog.nameKk')}>
          {(id) => <Input id={id} value={f.nameKk} onChange={txt('nameKk')} />}
        </Field>
        <Field label={t('catalog.descriptionRu')}>
          {(id) => <Textarea id={id} value={f.descriptionRu} onChange={txt('descriptionRu')} />}
        </Field>
        <Field label={t('catalog.descriptionKk')}>
          {(id) => <Textarea id={id} value={f.descriptionKk} onChange={txt('descriptionKk')} />}
        </Field>
        <Field label={t('directory.bringRu')}>
          {(id) => <Input id={id} value={f.whatToBringRu} onChange={txt('whatToBringRu')} />}
        </Field>
        <Field label={t('directory.bringKk')}>
          {(id) => <Input id={id} value={f.whatToBringKk} onChange={txt('whatToBringKk')} />}
        </Field>
        <Field label={t('directory.color')}>
          {(id) => (
            <Input
              id={id}
              type="color"
              value={f.color}
              onChange={txt('color')}
              className="h-11 w-24 p-1"
            />
          )}
        </Field>
        <Field label={t('schedule.level')} hint={t('common.optional')}>
          {(id) => <Input id={id} value={f.level} onChange={txt('level')} maxLength={40} />}
        </Field>
        <ImageUpload
          kind="class_type"
          label={t('directory.image')}
          value={f.imageUrl}
          onChange={(v) => set('imageUrl', v)}
        />
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t('directory.goals')}</legend>
          <div className="flex flex-wrap gap-x-4">
            {(goals.data ?? []).map((g) => (
              <Checkbox
                key={g.id}
                label={g.nameRu}
                checked={f.goalIds.includes(g.id)}
                onChange={(e) =>
                  set(
                    'goalIds',
                    e.target.checked ? [...f.goalIds, g.id] : f.goalIds.filter((x) => x !== g.id),
                  )
                }
              />
            ))}
          </div>
        </fieldset>
        {cur ? (
          <Checkbox
            label={t('directory.hide')}
            checked={f.isArchived}
            onChange={(e) => set('isArchived', e.target.checked)}
          />
        ) : null}
      </FormDialog>
    </>
  );
}

// ---------- trainers ----------

function Trainers({ onEdit, editing, close }: TabProps<AdminTrainer>) {
  const t = useT();
  const list = useTrainers();
  const classTypes = useClassTypes();
  const cur = editing && editing !== 'new' ? editing : null;
  const { f, txt, set } = useForm(editing, () => ({
    phone: cur?.phone ?? '',
    firstName: cur?.firstName ?? '',
    lastName: cur?.lastName ?? '',
    bioRu: cur?.bioRu ?? '',
    bioKk: cur?.bioKk ?? '',
    photoUrl: cur?.photoUrl ?? null,
    classTypeIds: cur?.classTypeIds ?? [],
    isActive: cur?.isActive ?? true,
  }));
  const phone = normalizePhone(f.phone);
  const common = {
    firstName: f.firstName.trim(),
    lastName: f.lastName.trim(),
    bioRu: nul(f.bioRu),
    bioKk: nul(f.bioKk),
    photoUrl: f.photoUrl,
    classTypeIds: f.classTypeIds,
    isActive: f.isActive,
  };
  const save = useMutate(
    () =>
      cur
        ? unwrap(directoryUpdateTrainer(cur.id, common))
        : unwrap(directoryCreateTrainer({ ...common, phone: phone! })),
    { invalidate: [qk.trainers, qk.staff], done: 'directory.saved', onSuccess: close },
  );
  const columns: Array<Column<AdminTrainer>> = [
    {
      header: t('directory.name'),
      cell: (r) => (
        <span className="flex items-center gap-2 font-medium">
          {r.photoUrl ? (
            <img src={r.photoUrl} alt="" className="size-8 rounded-full object-cover" />
          ) : null}
          {fullName(r)}
        </span>
      ),
    },
    { header: t('clients.phone'), cell: (r) => fmtPhone(r.phone) },
    {
      header: t('directory.classTypes'),
      cell: (r) =>
        r.classTypeIds
          .map((c) => classTypes.data?.find((x) => x.id === c)?.nameRu)
          .filter(Boolean)
          .join(', ') || '—',
    },
    { header: '', cell: (r) => active(t, r.isActive) },
  ];
  return (
    <>
      <List loading={list.isLoading} rows={list.data} columns={columns} onEdit={onEdit} />
      <FormDialog
        open={editing !== null}
        title={cur ? fullName(cur) : t('directory.newTrainer')}
        onClose={close}
        onSave={() => save.mutate(undefined)}
        valid={!!(common.firstName && common.lastName && (cur || phone))}
        pending={save.isPending}
      >
        {!cur ? (
          <Field
            label={t('clients.phone')}
            className="sm:col-span-2"
            hint={t('directory.trainerPhoneHint')}
          >
            {(id) => <Input id={id} type="tel" value={f.phone} onChange={txt('phone')} />}
          </Field>
        ) : null}
        <Field label={t('clients.firstName')}>
          {(id) => <Input id={id} value={f.firstName} onChange={txt('firstName')} />}
        </Field>
        <Field label={t('clients.lastName')}>
          {(id) => <Input id={id} value={f.lastName} onChange={txt('lastName')} />}
        </Field>
        <Field label={t('directory.bioRu')}>
          {(id) => <Textarea id={id} value={f.bioRu} onChange={txt('bioRu')} />}
        </Field>
        <Field label={t('directory.bioKk')}>
          {(id) => <Textarea id={id} value={f.bioKk} onChange={txt('bioKk')} />}
        </Field>
        <ImageUpload
          kind="trainer"
          label={t('directory.photo')}
          value={f.photoUrl}
          onChange={(v) => set('photoUrl', v)}
        />
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t('directory.classTypes')}</legend>
          <div className="flex flex-wrap gap-x-4">
            {(classTypes.data ?? [])
              .filter((c) => !c.isArchived)
              .map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.nameRu}
                  checked={f.classTypeIds.includes(c.id)}
                  onChange={(e) =>
                    set(
                      'classTypeIds',
                      e.target.checked
                        ? [...f.classTypeIds, c.id]
                        : f.classTypeIds.filter((x) => x !== c.id),
                    )
                  }
                />
              ))}
          </div>
        </fieldset>
        <Checkbox
          label={t('directory.activeLabel')}
          checked={f.isActive}
          onChange={(e) => set('isActive', e.target.checked)}
        />
      </FormDialog>
    </>
  );
}

// ---------- rooms ----------

function Rooms({ onEdit, editing, close }: TabProps<AdminRoom>) {
  const t = useT();
  const { branches, branch } = useStaff();
  const list = useRooms();
  const cur = editing && editing !== 'new' ? editing : null;
  const { f, txt, set } = useForm(editing, () => ({
    branchId: cur?.branchId ?? branch?.id ?? '',
    name: cur?.name ?? '',
    defaultCapacity: String(cur?.defaultCapacity ?? 12),
    isActive: cur?.isActive ?? true,
  }));
  const save = useMutate(
    () =>
      cur
        ? unwrap(
            directoryUpdateRoom(cur.id, {
              name: f.name.trim(),
              defaultCapacity: Number(f.defaultCapacity),
              isActive: f.isActive,
            }),
          )
        : unwrap(
            directoryCreateRoom({
              branchId: f.branchId,
              name: f.name.trim(),
              defaultCapacity: Number(f.defaultCapacity),
              isActive: true,
            }),
          ),
    { invalidate: [qk.rooms], done: 'directory.saved', onSuccess: close },
  );
  const columns: Array<Column<AdminRoom>> = [
    { header: t('directory.name'), cell: (r) => <span className="font-medium">{r.name}</span> },
    {
      header: t('nav.branch'),
      cell: (r) => branches.find((b) => b.id === r.branchId)?.name ?? '—',
    },
    { header: t('schedule.capacity'), cell: (r) => r.defaultCapacity },
    { header: '', cell: (r) => active(t, r.isActive) },
  ];
  return (
    <>
      <List loading={list.isLoading} rows={list.data} columns={columns} onEdit={onEdit} />
      <FormDialog
        open={editing !== null}
        title={cur ? cur.name : t('directory.newRoom')}
        onClose={close}
        onSave={() => save.mutate(undefined)}
        valid={!!(f.name.trim() && f.branchId && Number(f.defaultCapacity) >= 1)}
        pending={save.isPending}
      >
        <Field label={t('nav.branch')}>
          {(id) => (
            <Select id={id} value={f.branchId} onChange={txt('branchId')} disabled={!!cur}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('directory.name')}>
          {(id) => <Input id={id} value={f.name} onChange={txt('name')} />}
        </Field>
        <Field label={t('schedule.capacity')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={1}
              value={f.defaultCapacity}
              onChange={txt('defaultCapacity')}
            />
          )}
        </Field>
        {cur ? (
          <Checkbox
            label={t('directory.activeLabel')}
            checked={f.isActive}
            onChange={(e) => set('isActive', e.target.checked)}
          />
        ) : null}
      </FormDialog>
    </>
  );
}

// ---------- goals ----------

function Goals({ onEdit, editing, close }: TabProps<AdminGoal>) {
  const t = useT();
  const list = useGoals();
  const cur = editing && editing !== 'new' ? editing : null;
  const { f, txt, set } = useForm(editing, () => ({
    code: cur?.code ?? '',
    nameRu: cur?.nameRu ?? '',
    nameKk: cur?.nameKk ?? '',
    sort: String(cur?.sort ?? (list.data?.length ?? 0) * 10),
    isActive: cur?.isActive ?? true,
  }));
  const body = {
    code: f.code.trim(),
    nameRu: f.nameRu.trim(),
    nameKk: f.nameKk.trim(),
    sort: Number(f.sort),
    isActive: f.isActive,
  };
  const save = useMutate(
    () => (cur ? unwrap(directoryUpdateGoal(cur.id, body)) : unwrap(directoryCreateGoal(body))),
    {
      invalidate: [qk.goals],
      done: 'directory.saved',
      onSuccess: close,
    },
  );
  const columns: Array<Column<AdminGoal>> = [
    { header: t('directory.name'), cell: (r) => <span className="font-medium">{r.nameRu}</span> },
    { header: t('catalog.nameKk'), cell: (r) => r.nameKk },
    {
      header: t('directory.code'),
      cell: (r) => <span className="font-mono text-xs">{r.code}</span>,
    },
    { header: '', cell: (r) => active(t, r.isActive) },
  ];
  return (
    <>
      <p className="mb-3 text-sm text-muted">{t('directory.goalsHint')}</p>
      <List loading={list.isLoading} rows={list.data} columns={columns} onEdit={onEdit} />
      <FormDialog
        open={editing !== null}
        title={cur ? cur.nameRu : t('directory.newGoal')}
        onClose={close}
        onSave={() => save.mutate(undefined)}
        valid={!!(/^[a-z][a-z0-9_]{1,39}$/.test(body.code) && body.nameRu && body.nameKk)}
        pending={save.isPending}
      >
        <Field label={t('catalog.nameRu')}>
          {(id) => <Input id={id} value={f.nameRu} onChange={txt('nameRu')} />}
        </Field>
        <Field label={t('catalog.nameKk')}>
          {(id) => <Input id={id} value={f.nameKk} onChange={txt('nameKk')} />}
        </Field>
        <Field label={t('directory.code')} hint={t('directory.codeHint')}>
          {(id) => <Input id={id} value={f.code} onChange={txt('code')} />}
        </Field>
        <Field label={t('directory.sort')}>
          {(id) => <Input id={id} type="number" min={0} value={f.sort} onChange={txt('sort')} />}
        </Field>
        <Checkbox
          label={t('directory.activeLabel')}
          checked={f.isActive}
          onChange={(e) => set('isActive', e.target.checked)}
        />
      </FormDialog>
    </>
  );
}

// ---------- branches ----------

function Branches({ onEdit, editing, close }: TabProps<AdminBranch>) {
  const t = useT();
  const list = useBranches();
  const cur = editing && editing !== 'new' ? editing : null;
  const { f, txt, set } = useForm(editing, () => ({
    name: cur?.name ?? '',
    address: cur?.address ?? '',
    timezone: cur?.timezone ?? 'Asia/Almaty',
    lat: cur?.lat?.toString() ?? '',
    lng: cur?.lng?.toString() ?? '',
    altegioLocationId: cur?.altegioLocationId ?? '',
    isActive: cur?.isActive ?? true,
  }));
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  const body = {
    name: f.name.trim(),
    address: nul(f.address),
    timezone: f.timezone.trim(),
    lat: num(f.lat),
    lng: num(f.lng),
    altegioLocationId: nul(f.altegioLocationId),
    isActive: f.isActive,
  };
  const save = useMutate(
    () => (cur ? unwrap(directoryUpdateBranch(cur.id, body)) : unwrap(directoryCreateBranch(body))),
    {
      invalidate: [branchesKey],
      done: 'directory.saved',
      onSuccess: close,
    },
  );
  const columns: Array<Column<AdminBranch>> = [
    { header: t('directory.name'), cell: (r) => <span className="font-medium">{r.name}</span> },
    { header: t('directory.address'), cell: (r) => r.address ?? '—' },
    { header: t('directory.timezone'), cell: (r) => r.timezone },
    { header: t('directory.altegioLocation'), cell: (r) => r.altegioLocationId ?? '—' },
    { header: '', cell: (r) => active(t, r.isActive) },
  ];
  return (
    <>
      <List loading={list.isLoading} rows={list.data} columns={columns} onEdit={onEdit} />
      <FormDialog
        open={editing !== null}
        title={cur ? cur.name : t('directory.newBranch')}
        onClose={close}
        onSave={() => save.mutate(undefined)}
        valid={
          !!(body.name && body.timezone) &&
          !Number.isNaN(body.lat ?? 0) &&
          !Number.isNaN(body.lng ?? 0) &&
          (body.altegioLocationId === null || /^\d{1,12}$/.test(body.altegioLocationId))
        }
        pending={save.isPending}
      >
        <Field label={t('directory.name')}>
          {(id) => <Input id={id} value={f.name} onChange={txt('name')} />}
        </Field>
        <Field label={t('directory.address')}>
          {(id) => <Input id={id} value={f.address} onChange={txt('address')} />}
        </Field>
        <Field label={t('directory.timezone')}>
          {(id) => <Input id={id} value={f.timezone} onChange={txt('timezone')} />}
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('directory.lat')}>
            {(id) => <Input id={id} inputMode="decimal" value={f.lat} onChange={txt('lat')} />}
          </Field>
          <Field label={t('directory.lng')}>
            {(id) => <Input id={id} inputMode="decimal" value={f.lng} onChange={txt('lng')} />}
          </Field>
        </div>
        <Field label={t('directory.altegioLocation')} hint={t('directory.altegioLocationHint')}>
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              value={f.altegioLocationId}
              onChange={txt('altegioLocationId')}
            />
          )}
        </Field>
        <Checkbox
          label={t('directory.activeLabel')}
          checked={f.isActive}
          onChange={(e) => set('isActive', e.target.checked)}
        />
      </FormDialog>
    </>
  );
}
