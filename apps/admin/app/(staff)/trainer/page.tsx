'use client';

import { addDays, zonedDate, zonedTimeToUtc } from '@elastica/shared';
import { useState } from 'react';
import { SessionList } from '@/components/staff/session-list';
import { PageHeader, SkeletonRows, Tabs } from '@/components/ui/misc';
import { fullName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useSessions, useTrainers } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

/** Trainer cabinet: her own classes today or this week; each opens the roster with check-ins. */
export default function TrainerPage() {
  const t = useT();
  const { me, tz, isAdmin } = useStaff();
  const [range, setRange] = useState<'today' | 'week'>('today');
  // A trainer who is also an admin sees every session in the API, so filter by her trainer id.
  const trainers = useTrainers(isAdmin);
  const own = trainers.data?.find((x) => x.userId === me.id);
  const today = zonedDate(new Date(), tz);
  const from = zonedTimeToUtc(today, '00:00', tz).toISOString();
  const to = zonedTimeToUtc(addDays(today, range === 'today' ? 1 : 7), '00:00', tz).toISOString();
  const waiting = isAdmin && trainers.isLoading;
  const sessions = useSessions(
    { from, to, ...(own ? { trainerId: own.id } : {}) },
    { refetchInterval: 60_000 },
  );
  return (
    <>
      <PageHeader title={t('trainer.title', { name: fullName(me) })}>
        <p className="mt-1 text-sm text-muted">{t('trainer.subtitle')}</p>
      </PageHeader>
      <Tabs
        value={range}
        onChange={setRange}
        items={[
          { value: 'today', label: t('trainer.today') },
          { value: 'week', label: t('trainer.week') },
        ]}
      />
      {waiting ? (
        <SkeletonRows />
      ) : (
        <SessionList
          sessions={isAdmin && !own ? [] : sessions.data}
          loading={sessions.isLoading}
          showTrainer={false}
          groupByDay={range === 'week'}
          empty={isAdmin && !own ? t('trainer.notTrainer') : t('trainer.empty')}
        />
      )}
    </>
  );
}
