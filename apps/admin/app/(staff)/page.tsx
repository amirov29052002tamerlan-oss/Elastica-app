'use client';

import type { ClientRow } from '@elastica/api-client';
import { addDays, zonedDate, zonedTimeToUtc } from '@elastica/shared';
import { useRouter } from 'next/navigation';
import { ClientPicker } from '@/components/staff/client-picker';
import { SessionList } from '@/components/staff/session-list';
import { Card, PageHeader } from '@/components/ui/misc';
import { fmtDay } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useSessions } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

/** Front desk home: today's classes of the branch and a client search. */
export default function TodayPage() {
  const t = useT();
  const router = useRouter();
  const { branch, tz, locale } = useStaff();
  const today = zonedDate(new Date(), tz);
  const sessions = useSessions(
    {
      from: zonedTimeToUtc(today, '00:00', tz).toISOString(),
      to: zonedTimeToUtc(addDays(today, 1), '00:00', tz).toISOString(),
      branchId: branch?.id,
    },
    { refetchInterval: 30_000 },
  );
  const list = sessions.data ?? [];
  const live = list.filter((s) => s.status !== 'cancelled');
  const booked = live.reduce((n, s) => n + s.booked, 0);
  const attended = live.reduce((n, s) => n + s.attended, 0);
  const seats = live.reduce((n, s) => n + s.capacity, 0);
  return (
    <>
      <PageHeader title={t('today.title')}>
        <p className="mt-1 text-sm text-muted">
          {fmtDay(today, locale)} · {branch?.name}
        </p>
      </PageHeader>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label={t('today.classes')} value={live.length} />
        <Stat label={t('today.booked')} value={seats ? `${booked} / ${seats}` : booked} />
        <Stat label={t('today.attended')} value={attended} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <SessionList
          sessions={sessions.data}
          loading={sessions.isLoading}
          groupByDay={false}
          empty={t('today.empty')}
        />
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">{t('today.findClient')}</h2>
          <ClientPicker onPick={(c: ClientRow) => router.push(`/clients/${c.id}`)} />
        </Card>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
    </Card>
  );
}
