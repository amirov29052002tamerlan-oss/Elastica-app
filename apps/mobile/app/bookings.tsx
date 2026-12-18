import type { MyBooking, MyWaitlistEntry } from '@elastica/api-client';
import { spacing } from '@elastica/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useMyBookings, useMyWaitlist } from '../src/data/queries';
import { useWhen } from '../src/features/useDayLabel';
import { useLoc } from '../src/lib/hooks';
import { Card, Chip, EmptyState, Screen, Segmented, SkeletonCard, T } from '../src/ui';

type Tab = 'upcoming' | 'past' | 'waitlist';

const TONE = {
  booked: 'accent',
  attended: 'success',
  cancelled: 'default',
  late_cancel: 'warning',
  no_show: 'warning',
} as const;

/** «Мои записи»: upcoming, past (attended / no-show / cancelled), waitlist. */
export default function BookingsScreen() {
  const { t } = useTranslation();
  const loc = useLoc();
  const when = useWhen();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('upcoming');
  const upcoming = useMyBookings('upcoming');
  const past = useMyBookings('past');
  const waitlist = useMyWaitlist();
  const q = tab === 'upcoming' ? upcoming : tab === 'past' ? past : waitlist;

  const row = (key: string, sessionId: string, s: MyBooking['session'], badge: React.ReactNode) => (
    <Card key={key} onPress={() => router.push(`/session/${sessionId}`)}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
        <T variant="label" bold style={{ flex: 1 }}>
          {loc(s.classType.nameRu, s.classType.nameKk)}
        </T>
        {badge}
      </View>
      <T color="textMuted">
        {when(s.startsAt)} · {[s.trainer.firstName, s.trainer.lastName].filter(Boolean).join(' ')}
      </T>
    </Card>
  );

  const empty = {
    upcoming: { title: t('bookings.emptyUpcoming'), action: t('home.openSchedule') },
    past: { title: t('bookings.emptyPast') },
    waitlist: { title: t('bookings.emptyWaitlist') },
  }[tab];

  return (
    <Screen
      back
      title={t('bookings.title')}
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        items={[
          { key: 'upcoming', label: t('bookings.upcoming') },
          { key: 'past', label: t('bookings.past') },
          { key: 'waitlist', label: t('bookings.waitlist') },
        ]}
      />
      {q.isPending && !q.data ? (
        <SkeletonCard />
      ) : !q.data?.length ? (
        <EmptyState
          title={empty.title}
          action={'action' in empty ? empty.action : undefined}
          onAction={() => router.push('/schedule')}
        />
      ) : tab === 'waitlist' ? (
        (q.data as MyWaitlistEntry[]).map((w) =>
          row(
            w.id,
            w.sessionId,
            w.session,
            <Chip
              label={t(`bookings.waitStatus.${w.status}`, { position: w.position ?? '—' })}
              tone={w.status === 'offered' ? 'accent' : 'default'}
            />,
          ),
        )
      ) : (
        (q.data as MyBooking[]).map((b) =>
          row(
            b.id,
            b.sessionId,
            b.session,
            <Chip label={t(`bookings.status.${b.status}`)} tone={TONE[b.status]} />,
          ),
        )
      )}
    </Screen>
  );
}
