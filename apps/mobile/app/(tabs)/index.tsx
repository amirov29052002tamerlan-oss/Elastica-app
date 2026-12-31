import type { Membership } from '@elastica/api-client';
import { radius, spacing } from '@elastica/shared';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, View } from 'react-native';
import { useAuth } from '../../src/data/auth';
import { useAppConfig, useBanners, useMyBookings, useMyMemberships } from '../../src/data/queries';
import { openTarget } from '../../src/data/open-target';
import { Bell } from '../../src/features/Bell';
import { useCancelFlow } from '../../src/features/CancelBooking';
import { MarketingCard } from '../../src/features/MarketingCard';
import { MembershipCard } from '../../src/features/MembershipCard';
import { PendingOrderCard } from '../../src/features/PendingOrderCard';
import { useWhen } from '../../src/features/useDayLabel';
import { checkinWindow, nextBooking } from '../../src/lib/booking';
import { useLoc, useLocale, useNow, useTz } from '../../src/lib/hooks';
import { linkTarget } from '../../src/lib/push-route';
import { formatTime, formatUntil } from '../../src/lib/time';
import { Button, Card, EmptyState, Screen, SkeletonCard, T } from '../../src/ui';

const ORDER: Record<Membership['status'], number> = {
  active: 0,
  pending_activation: 1,
  frozen: 2,
  expired: 3,
  cancelled: 4,
};

/** The membership shown on Home: an active one first, the one that ends soonest. */
function mainMembership(list: Membership[] | undefined): Membership | null {
  return (
    [...(list ?? [])]
      .filter((m) => m.status !== 'cancelled' && m.status !== 'expired')
      .sort(
        (a, b) =>
          ORDER[a.status] - ORDER[b.status] ||
          (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999'),
      )[0] ?? null
  );
}

export default function HomeScreen() {
  const { t } = useTranslation();
  const loc = useLoc();
  const locale = useLocale();
  const tz = useTz();
  const router = useRouter();
  const now = useNow(15_000);
  const when = useWhen();
  const user = useAuth((s) => s.user);
  const config = useAppConfig().data;
  const bookings = useMyBookings('upcoming');
  const memberships = useMyMemberships();
  const banners = useBanners();
  const cancel = useCancelFlow();

  const next = nextBooking(bookings.data, now);
  const main = mainMembership(memberships.data);
  const win = next
    ? checkinWindow(
        next.session.startsAt,
        now,
        config?.checkinOpenMin ?? 30,
        config?.checkinCloseMin ?? 15,
      )
    : null;
  const refreshing = bookings.isRefetching || memberships.isRefetching;

  return (
    <Screen
      title={user?.firstName ? t('home.hello', { name: user.firstName }) : t('tabs.home')}
      right={<Bell />}
      onRefresh={() => {
        void bookings.refetch();
        void memberships.refetch();
        void banners.refetch();
      }}
      refreshing={refreshing}
    >
      {/* next booking */}
      <T variant="caption" color="textMuted" accessibilityRole="header">
        {t('home.nextBooking').toUpperCase()}
      </T>
      {bookings.isPending && !bookings.data ? (
        <SkeletonCard />
      ) : next ? (
        <Card testID="next-booking" onPress={() => router.push(`/session/${next.session.id}`)}>
          <T variant="title">{loc(next.session.classType.nameRu, next.session.classType.nameKk)}</T>
          <T>{when(next.session.startsAt, now)}</T>
          <T color="textMuted">
            {[next.session.trainer.firstName, next.session.trainer.lastName]
              .filter(Boolean)
              .join(' ')}{' '}
            · {next.session.room.name}
          </T>
          <T color="accent" bold>
            {new Date(next.session.startsAt) > now
              ? t('home.startsIn', {
                  time: formatUntil(new Date(next.session.startsAt), now, locale),
                })
              : t('home.startsNow')}
          </T>
          <Button
            variant="secondary"
            title={t('home.cancelBooking')}
            onPress={() => cancel.start({ bookingId: next.id, startsAt: next.session.startsAt })}
          />
        </Card>
      ) : (
        <Card>
          <EmptyState
            title={t('home.noBookings')}
            action={t('home.openSchedule')}
            onAction={() => router.push('/schedule')}
          />
        </Card>
      )}

      {/* QR check-in: active from checkin_open_min before the start */}
      <Button
        testID="home-checkin"
        title={t('home.checkinButton')}
        disabled={win?.state !== 'open'}
        onPress={() => router.push('/scanner')}
        style={{ minHeight: 64 }}
      />
      {win?.state === 'before' ? (
        <T variant="caption" color="textMuted" center>
          {t('home.checkinOpensAt', { time: formatTime(win.opensAt, tz) })}
        </T>
      ) : null}

      {/* membership; an order still being paid in Kaspi comes first */}
      <PendingOrderCard />
      {memberships.isPending && !memberships.data ? (
        <SkeletonCard />
      ) : main ? (
        <MembershipCard m={main} onPress={() => router.push('/memberships')} />
      ) : (
        <Card>
          <EmptyState
            title={t('home.noMembership')}
            action={t('home.buyMembership')}
            onAction={() => router.push({ pathname: '/memberships', params: { tab: 'catalog' } })}
          />
        </Card>
      )}

      <Button
        variant="ghost"
        title={t('home.myBookings')}
        onPress={() => router.push('/bookings')}
      />

      <MarketingCard />

      {/* banners from the admin */}
      {banners.data?.length ? (
        <View style={{ gap: spacing.sm }}>
          <T variant="caption" color="textMuted" accessibilityRole="header">
            {t('home.news').toUpperCase()}
          </T>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.md }}
          >
            {banners.data.map((b) => (
              <Card
                key={b.id}
                testID="banner"
                accessibilityLabel={loc(b.titleRu, b.titleKk)}
                onPress={linkTarget(b.link) ? () => openTarget(linkTarget(b.link)) : undefined}
                style={{ width: 260, padding: 0, overflow: 'hidden' }}
              >
                <Image
                  source={{ uri: b.imageUrl }}
                  style={{
                    width: 260,
                    height: 120,
                    borderTopLeftRadius: radius.lg,
                    borderTopRightRadius: radius.lg,
                  }}
                  accessibilityIgnoresInvertColors
                />
                <T variant="label" style={{ padding: spacing.md, paddingTop: 0 }}>
                  {loc(b.titleRu, b.titleKk)}
                </T>
              </Card>
            ))}
          </ScrollView>
        </View>
      ) : null}
      {cancel.sheet}
    </Screen>
  );
}
