import { spacing } from '@elastica/shared';
import * as Calendar from 'expo-calendar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, View } from 'react-native';
import { useLiveSeats } from '../../src/data/live';
import { enablePush, pushPermission } from '../../src/data/push';
import {
  useAcceptOffer,
  useAppConfig,
  useBook,
  useJoinWaitlist,
  useLeaveWaitlist,
  useMyWaitlist,
  useSession,
} from '../../src/data/queries';
import { useCancelFlow } from '../../src/features/CancelBooking';
import { useWhen } from '../../src/features/useDayLabel';
import { errorCode, errorKey } from '../../src/lib/errors';
import { haptic, useLoc, useTz } from '../../src/lib/hooks';
import { formatTime } from '../../src/lib/time';
import { Avatar, Button, Card, Chip, Screen, Sheet, SkeletonCard, T, toast } from '../../src/ui';

/** Class card: about, what to bring, trainer, cancellation rules, booking with the membership it uses. */
export default function SessionScreen() {
  const { t } = useTranslation();
  const loc = useLoc();
  const tz = useTz();
  const when = useWhen();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useSession(id);
  const config = useAppConfig().data;
  const waitlist = useMyWaitlist();
  const book = useBook();
  const join = useJoinWaitlist();
  const leave = useLeaveWaitlist();
  const accept = useAcceptOffer();
  const cancel = useCancelFlow();
  const [askPush, setAskPush] = useState(false);
  useLiveSeats(id ? [id] : []);

  const s = session.data;
  if (!s)
    return (
      <Screen back>
        {session.isError ? (
          <T color="danger">{t(errorKey(session.error))}</T>
        ) : (
          <SkeletonCard lines={6} />
        )}
      </Screen>
    );

  const started = new Date(s.startsAt) <= new Date();
  const full = s.free <= 0;
  const entry = waitlist.data?.find((w) => w.sessionId === s.id);
  const trainer = [s.trainer.firstName, s.trainer.lastName].filter(Boolean).join(' ');
  const name = loc(s.classType.nameRu, s.classType.nameKk);
  const m = s.membershipToUse;

  const onBook = () =>
    book.mutate(s.id, {
      onSuccess: async () => {
        haptic.success();
        toast.success(t('session.bookedToast'));
        if ((await pushPermission()) === 'undetermined') setAskPush(true);
      },
      onError: (e) => {
        haptic.error();
        if (errorCode(e) === 'NO_MEMBERSHIP' || errorCode(e) === 'MEMBERSHIP_INVALID') goBuy();
        else toast.error(t(errorKey(e)));
      },
    });
  const goBuy = () =>
    router.push({
      pathname: '/memberships',
      params: { tab: 'catalog', classTypeId: s.classType.id },
    });

  const addToCalendar = async () => {
    const { status } = await Calendar.requestCalendarPermissionsAsync();
    if (status !== 'granted') return;
    const cal = await Calendar.getDefaultCalendarAsync().catch(() => null);
    const cals = cal ? [cal] : await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    const target = cals.find((x) => x.allowsModifications) ?? cals[0];
    if (!target) return;
    await Calendar.createEventAsync(target.id, {
      title: `Elastica: ${name}`,
      startDate: new Date(s.startsAt),
      endDate: new Date(s.endsAt),
      location: s.room.name,
      timeZone: tz,
      alarms: [{ relativeOffset: -120 }],
    });
    toast.success(t('session.addedToCalendar'));
  };

  let action: React.ReactNode;
  if (s.status === 'cancelled')
    action = (
      <T color="danger" center>
        {t('schedule.cancelled')}
      </T>
    );
  else if (s.myBookingId)
    action = (
      <>
        <Chip label={t('session.booked')} tone="success" />
        {!started ? (
          <Button
            testID="cancel-booking"
            variant="secondary"
            title={t('session.cancelBooking')}
            onPress={() => cancel.start({ bookingId: s.myBookingId!, startsAt: s.startsAt })}
          />
        ) : null}
        {Platform.OS !== 'web' && !started ? (
          <Button
            variant="ghost"
            title={t('session.addToCalendar')}
            onPress={() => void addToCalendar()}
          />
        ) : null}
      </>
    );
  else if (started)
    action = (
      <T color="textMuted" center>
        {t('session.started')}
      </T>
    );
  else if (entry?.status === 'offered')
    action = (
      <>
        <T variant="title">{t('session.offerTitle')}</T>
        {entry.offeredUntil ? (
          <T color="textMuted">
            {t('session.offerUntil', { time: formatTime(entry.offeredUntil, tz) })}
          </T>
        ) : null}
        <Button
          title={t('session.accept')}
          loading={accept.isPending}
          onPress={() =>
            accept.mutate(entry.id, {
              onSuccess: () => {
                haptic.success();
                toast.success(t('session.bookedToast'));
              },
              onError: (e) => toast.error(t(errorKey(e))),
            })
          }
        />
      </>
    );
  else if (entry)
    action = (
      <>
        <T center>{t('session.waitlistJoined', { position: entry.position ?? '—' })}</T>
        <Button
          variant="secondary"
          title={t('session.waitlistLeave')}
          loading={leave.isPending}
          onPress={() => leave.mutate(entry.id)}
        />
      </>
    );
  else if (full)
    action = (
      <>
        <T color="danger" center bold>
          {t('schedule.noSeats')}
        </T>
        {config?.waitlistEnabled !== false ? (
          <Button
            testID="join-waitlist"
            title={t('schedule.joinWaitlist')}
            loading={join.isPending}
            onPress={() =>
              join.mutate(s.id, {
                onSuccess: (w) =>
                  toast.success(t('session.waitlistJoined', { position: w.position ?? '—' })),
                onError: (e) => toast.error(t(errorKey(e))),
              })
            }
          />
        ) : null}
      </>
    );
  else if (!m)
    action = (
      <>
        <T color="textMuted" center>
          {t('session.noFit')}
        </T>
        <Button testID="buy-membership" title={t('schedule.buyMembership')} onPress={goBuy} />
      </>
    );
  else
    action = (
      <>
        <T variant="caption" color="textMuted" center testID="will-use">
          {m.visitsLeft === null
            ? t('session.willUse', { name: loc(m.nameRu, m.nameKk) })
            : t('session.willUseLeft', { name: loc(m.nameRu, m.nameKk), left: m.visitsLeft - 1 })}
        </T>
        <Button
          testID="book"
          title={t('schedule.book')}
          loading={book.isPending}
          onPress={onBook}
        />
      </>
    );

  return (
    <Screen
      back
      title={name}
      footer={action}
      onRefresh={() => void session.refetch()}
      refreshing={session.isRefetching}
    >
      <Card>
        <T variant="title">{when(s.startsAt)}</T>
        <T color="textMuted">
          {t('common.durationMin', { count: s.durationMin })} · {s.room.name}
          {s.level ? ` · ${t('schedule.level', { level: s.level })}` : ''}
        </T>
        <T bold color={full ? 'danger' : 'success'} testID="seats">
          {full
            ? t('schedule.noSeats')
            : t('schedule.freeSeats', { free: s.free, capacity: s.capacity })}
        </T>
      </Card>
      {loc(s.classType.descriptionRu, s.classType.descriptionKk) ? (
        <View style={{ gap: spacing.xs }}>
          <T variant="label" bold>
            {t('session.about')}
          </T>
          <T color="textMuted">{loc(s.classType.descriptionRu, s.classType.descriptionKk)}</T>
        </View>
      ) : null}
      {loc(s.classType.whatToBringRu, s.classType.whatToBringKk) ? (
        <View style={{ gap: spacing.xs }}>
          <T variant="label" bold>
            {t('session.whatToBring')}
          </T>
          <T color="textMuted">{loc(s.classType.whatToBringRu, s.classType.whatToBringKk)}</T>
        </View>
      ) : null}
      <Card style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
        <Avatar uri={s.trainer.photoUrl} name={trainer} size={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="caption" color="textMuted">
            {t('session.trainer')}
          </T>
          <T variant="label" bold>
            {trainer}
          </T>
          {loc(s.trainer.bioRu, s.trainer.bioKk) ? (
            <T color="textMuted">{loc(s.trainer.bioRu, s.trainer.bioKk)}</T>
          ) : null}
        </View>
      </Card>
      <View style={{ gap: spacing.xs }}>
        <T variant="label" bold>
          {t('session.rules')}
        </T>
        <T color="textMuted">
          {(config?.lateCancelBurns ?? true)
            ? t('session.rulesText', { hours: s.freeCancelHours })
            : t('session.rulesTextNoBurn', { hours: s.freeCancelHours })}
        </T>
      </View>
      {cancel.sheet}
      <Sheet visible={askPush} onClose={() => setAskPush(false)} title={t('push.askTitle')}>
        <T color="textMuted">{t('push.askText')}</T>
        <Button
          title={t('push.allow')}
          onPress={() => {
            setAskPush(false);
            void enablePush(true);
          }}
        />
        <Button variant="ghost" title={t('push.later')} onPress={() => setAskPush(false)} />
      </Sheet>
    </Screen>
  );
}
