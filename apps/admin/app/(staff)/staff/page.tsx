'use client';

import { type StaffMember, directoryAddStaff, directorySetRoles } from '@elastica/api-client';
import { STAFF_ROLE_VALUES, normalizePhone } from '@elastica/shared';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { type Column, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input } from '@/components/ui/field';
import { Badge, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtPhone, fullName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useStaffList } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

type StaffRole = (typeof STAFF_ROLE_VALUES)[number];

function RolePicker({
  value,
  onChange,
}: {
  value: StaffRole[];
  onChange: (v: StaffRole[]) => void;
}) {
  const t = useT();
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{t('staff.roles')}</legend>
      <div className="flex flex-col">
        {STAFF_ROLE_VALUES.map((r) => (
          <Checkbox
            key={r}
            label={
              <span>
                {t(`role.${r}`)}{' '}
                <span className="text-xs text-muted">· {t(`staff.roleHint.${r}`)}</span>
              </span>
            }
            checked={value.includes(r)}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))
            }
          />
        ))}
      </div>
    </fieldset>
  );
}

export default function StaffPage() {
  const t = useT();
  const { me } = useStaff();
  const list = useStaffList();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const columns: Array<Column<StaffMember>> = [
    {
      header: t('clients.name'),
      cell: (r) => (
        <span className="font-medium">
          {fullName(r)}
          {r.userId === me.id ? (
            <span className="ml-2 text-xs text-muted">{t('staff.you')}</span>
          ) : null}
        </span>
      ),
    },
    { header: t('clients.phone'), cell: (r) => fmtPhone(r.phone) },
    {
      header: t('staff.roles'),
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          {r.roles
            .filter((x) => x !== 'client')
            .map((x) => (
              <Badge key={x} tone={x === 'owner' ? 'accent' : 'neutral'}>
                {t(`role.${x}`)}
              </Badge>
            ))}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title={t('staff.title')}
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" /> {t('staff.add')}
          </Button>
        }
      >
        <p className="mt-1 text-sm text-muted">{t('staff.subtitle')}</p>
      </PageHeader>
      {list.isLoading ? (
        <SkeletonRows />
      ) : list.data?.length ? (
        <DataTable
          columns={columns}
          data={list.data}
          rowKey={(r) => r.userId}
          onRowClick={setEditing}
        />
      ) : (
        <EmptyState title={t('common.empty')} />
      )}
      <AddDialog open={adding} onClose={() => setAdding(false)} />
      <RolesDialog member={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function AddDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [f, setF] = useState({ phone: '', firstName: '', lastName: '' });
  const [roles, setRoles] = useState<StaffRole[]>(['admin']);
  useEffect(() => {
    if (open) {
      setF({ phone: '', firstName: '', lastName: '' });
      setRoles(['admin']);
    }
  }, [open]);
  const phone = normalizePhone(f.phone);
  const save = useMutate(
    () =>
      unwrap(
        directoryAddStaff({
          phone: phone!,
          firstName: f.firstName.trim(),
          lastName: f.lastName.trim(),
          roles,
        }),
      ),
    { invalidate: [qk.staff, qk.trainers], done: 'staff.added', onSuccess: onClose },
  );
  const txt = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('staff.add')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={
              !phone || !f.firstName.trim() || !f.lastName.trim() || !roles.length || save.isPending
            }
            onClick={() => save.mutate(undefined)}
          >
            {t('common.add')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field
          label={t('clients.phone')}
          hint={t('staff.phoneHint')}
          error={f.phone && !phone ? t('login.badPhone') : undefined}
        >
          {(id) => <Input id={id} type="tel" value={f.phone} onChange={txt('phone')} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('clients.firstName')}>
            {(id) => <Input id={id} value={f.firstName} onChange={txt('firstName')} />}
          </Field>
          <Field label={t('clients.lastName')}>
            {(id) => <Input id={id} value={f.lastName} onChange={txt('lastName')} />}
          </Field>
        </div>
        <RolePicker value={roles} onChange={setRoles} />
      </div>
    </Dialog>
  );
}

function RolesDialog({ member, onClose }: { member: StaffMember | null; onClose: () => void }) {
  const t = useT();
  const [roles, setRoles] = useState<StaffRole[]>([]);
  useEffect(() => {
    setRoles((member?.roles ?? []).filter((r): r is StaffRole => r !== 'client'));
  }, [member]);
  const save = useMutate(() => unwrap(directorySetRoles(member!.userId, { roles })), {
    invalidate: [qk.staff, qk.trainers],
    done: 'staff.saved',
    onSuccess: onClose,
  });
  return (
    <Dialog
      open={!!member}
      onClose={onClose}
      title={member ? fullName(member) : ''}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={save.isPending} onClick={() => save.mutate(undefined)}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <RolePicker value={roles} onChange={setRoles} />
        {!roles.length ? <p className="text-sm text-warning">{t('staff.noRolesWarning')}</p> : null}
        <p className="text-xs text-muted">{t('staff.relogin')}</p>
      </div>
    </Dialog>
  );
}
