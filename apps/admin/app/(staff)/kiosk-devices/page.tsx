'use client';

import {
  type KioskDevice,
  type KioskPairingCode,
  kioskCreate,
  kioskPairingCode,
  kioskRevoke,
} from '@elastica/api-client';
import { ExternalLink, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';
import { Badge, Card, EmptyState, PageHeader, SkeletonRows } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtDateTime, fmtTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useKiosks } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

const ONLINE_MS = 2 * 60_000;

export default function KioskDevicesPage() {
  const t = useT();
  const { branch, tz } = useStaff();
  const list = useKiosks(branch?.id);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState<KioskPairingCode | null>(null);
  const [revoking, setRevoking] = useState<KioskDevice | null>(null);
  const [reason, setReason] = useState('');
  const create = useMutate(() => unwrap(kioskCreate({ branchId: branch!.id, name: name.trim() })), {
    invalidate: [qk.kiosks],
    onSuccess: (r) => {
      setAdding(false);
      setName('');
      setCode(r);
    },
  });
  const pair = useMutate((id: string) => unwrap(kioskPairingCode(id)), {
    invalidate: [qk.kiosks],
    onSuccess: setCode,
  });
  const revoke = useMutate(
    () => unwrap(kioskRevoke(revoking!.id, { reason: reason.trim() || undefined })),
    {
      invalidate: [qk.kiosks],
      done: 'kiosk.revoked',
      onSuccess: () => {
        setRevoking(null);
        setReason('');
      },
    },
  );
  const now = Date.now();
  return (
    <>
      <PageHeader
        title={t('kiosk.title')}
        actions={
          <>
            <a href="/kiosk" target="_blank" rel="noreferrer">
              <Button variant="outline">
                <ExternalLink className="size-4" /> {t('kiosk.openPage')}
              </Button>
            </a>
            <Button onClick={() => setAdding(true)} disabled={!branch}>
              <Plus className="size-4" /> {t('kiosk.add')}
            </Button>
          </>
        }
      >
        <p className="mt-1 text-sm text-muted">{t('kiosk.subtitle')}</p>
      </PageHeader>
      {list.isLoading ? (
        <SkeletonRows />
      ) : !list.data?.length ? (
        <EmptyState
          title={t('kiosk.empty')}
          action={<Button onClick={() => setAdding(true)}>{t('kiosk.add')}</Button>}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.data.map((d) => {
            const online = d.isActive && d.lastSeenAt && now - Date.parse(d.lastSeenAt) < ONLINE_MS;
            return (
              <Card key={d.id}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{d.name}</h3>
                  {!d.isActive ? (
                    <Badge tone="danger">{t('kiosk.revokedBadge')}</Badge>
                  ) : !d.pairedAt ? (
                    <Badge tone="warning">{t('kiosk.notPaired')}</Badge>
                  ) : online ? (
                    <Badge tone="success">{t('kiosk.online')}</Badge>
                  ) : (
                    <Badge>{t('kiosk.offline')}</Badge>
                  )}
                </div>
                <p className="mt-1 text-sm text-muted">
                  {d.lastSeenAt
                    ? t('kiosk.lastSeen', { at: fmtDateTime(d.lastSeenAt, tz) })
                    : t('kiosk.neverSeen')}
                </p>
                {d.isActive ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => pair.mutate(d.id)}
                      disabled={pair.isPending}
                    >
                      {d.pairedAt ? t('kiosk.repair') : t('kiosk.getCode')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRevoking(d)}>
                      {t('kiosk.revoke')}
                    </Button>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title={t('kiosk.add')}
        footer={
          <>
            <Button variant="outline" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={!name.trim() || create.isPending}
              onClick={() => create.mutate(undefined)}
            >
              {t('common.create')}
            </Button>
          </>
        }
      >
        <Field label={t('kiosk.name')} hint={t('kiosk.nameHint', { branch: branch?.name ?? '' })}>
          {(id) => (
            <Input
              id={id}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              autoFocus
            />
          )}
        </Field>
      </Dialog>
      <Dialog open={!!code} onClose={() => setCode(null)} title={code?.device.name ?? ''}>
        {code ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-muted">{t('kiosk.codeText')}</p>
            <p className="font-mono text-5xl font-bold tracking-[0.3em]" data-testid="pairing-code">
              {code.pairingCode}
            </p>
            <p className="text-sm text-muted">
              {t('kiosk.codeUntil', { time: fmtTime(code.pairingExpiresAt, tz) })}
            </p>
          </div>
        ) : null}
      </Dialog>
      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title={t('kiosk.revoke')}
        footer={
          <>
            <Button variant="outline" onClick={() => setRevoking(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate(undefined)}
            >
              {t('kiosk.revoke')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm">{t('kiosk.revokeText', { name: revoking?.name ?? '' })}</p>
          <Field label={t('common.reason')} hint={t('common.optional')}>
            {(id) => (
              <Input
                id={id}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
              />
            )}
          </Field>
        </div>
      </Dialog>
    </>
  );
}
