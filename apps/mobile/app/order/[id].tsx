import { formatKzt, spacing } from '@elastica/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking, View } from 'react-native';
import { usePendingOrder } from '../../src/data/pending-order';
import { useCancelOrder, useOrder } from '../../src/data/queries';
import { MembershipCard } from '../../src/features/MembershipCard';
import { errorKey } from '../../src/lib/errors';
import { haptic, useLoc, useLocale, useNow } from '../../src/lib/hooks';
import { mmss, orderView, secondsLeft } from '../../src/lib/order';
import { Button, Card, Screen, SkeletonCard, T, toast, useTheme } from '../../src/ui';

/**
 * «Ожидаем оплату…» (CLAUDE.md, «Оплата», steps 3–6): the status is polled every 3 s and when
 * the client returns from Kaspi; then «Абонемент оформлен», «Время истекло» or «Не прошла».
 */
export default function OrderScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const loc = useLoc();
  const locale = useLocale();
  const c = useTheme();
  const now = useNow(1_000);
  const { id } = useLocalSearchParams<{ id: string }>();
  const order = useOrder(id);
  const cancel = useCancelOrder();
  const pending = usePendingOrder();
  const o = order.data;
  const view = o ? orderView(o) : null;

  // forget the open order once it is settled, and celebrate a payment once
  const celebrated = useRef(false);
  useEffect(() => {
    if (!o || o.status === 'pending') return;
    if (pending.order?.id === o.id) pending.set(null);
    if (o.status === 'paid' && !celebrated.current) {
      celebrated.current = true;
      haptic.success();
    }
  }, [o, pending]);

  if (!o || !view) {
    return (
      <Screen back title={t('order.title')}>
        {order.isError ? (
          <T color="danger">{t(errorKey(order.error))}</T>
        ) : (
          <SkeletonCard lines={4} />
        )}
      </Screen>
    );
  }

  const name = loc(o.typeNameRu, o.typeNameKk);
  const head = (
    <Card>
      <T variant="caption" color="textMuted" selectable>
        {t('order.number', { number: o.number })}
      </T>
      <T variant="title">{name}</T>
      <T variant="h1">{formatKzt(o.amountKzt, locale)}</T>
    </Card>
  );

  const left = secondsLeft(o.expiresAt, now);
  return (
    <Screen
      back
      title={t('order.title')}
      onRefresh={() => void order.refetch()}
      refreshing={order.isRefetching}
    >
      {head}

      {view === 'waiting' ? (
        <Card testID="order-waiting">
          <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
            <ActivityIndicator color={c.accent} />
            <T variant="title">{t('order.waiting')}</T>
          </View>
          <T color="textMuted">{t('order.waitingHint')}</T>
          {left > 0 ? (
            <T color="accent" bold accessibilityLiveRegion="polite">
              {t('order.timeLeft', { time: mmss(left) })}
            </T>
          ) : null}
        </Card>
      ) : null}

      {view === 'manual' ? (
        <Card testID="order-manual">
          <T variant="title">{t('order.manualTitle')}</T>
          <T color="textMuted">{t('order.manualComment')}</T>
          <T variant="h1" selectable testID="order-number">
            {o.number}
          </T>
          <T color="textMuted">{t('order.manualHint')}</T>
        </Card>
      ) : null}

      {(view === 'waiting' || view === 'manual') && o.paymentUrl ? (
        <>
          <Button
            variant="kaspi"
            title={t('order.reopen')}
            onPress={() => void Linking.openURL(o.paymentUrl!)}
          />
          <Button
            variant="ghost"
            title={t('order.cancel')}
            loading={cancel.isPending}
            onPress={() =>
              cancel.mutate(o.id, {
                onSuccess: () => {
                  pending.set(null);
                  toast.success(t('order.cancelled'));
                },
                onError: (e) => toast.error(t(errorKey(e))),
              })
            }
          />
        </>
      ) : null}

      {view === 'paid' ? (
        <>
          <Card testID="order-paid">
            <T variant="title" color="success">
              {t('order.paidTitle')} ✓
            </T>
            <T color="textMuted">{t('order.paidText')}</T>
          </Card>
          {o.membership ? <MembershipCard m={o.membership} /> : null}
          <Button title={t('order.book')} onPress={() => router.replace('/schedule')} />
          <Button
            variant="secondary"
            title={t('order.toMemberships')}
            onPress={() => router.replace('/memberships')}
          />
        </>
      ) : null}

      {view === 'expired' || view === 'failed' ? (
        <>
          <Card testID={`order-${view}`}>
            <T variant="title">
              {t(view === 'expired' ? 'order.expiredTitle' : 'order.failedTitle')}
            </T>
            <T color="textMuted">
              {t(view === 'expired' ? 'order.expiredText' : 'order.failedText')}
            </T>
          </Card>
          <Button
            title={t('order.retry')}
            onPress={() => router.replace(`/checkout/${o.typeId}`)}
          />
        </>
      ) : null}

      {view === 'refunded' ? (
        <Card>
          <T variant="title">{t('order.refundedTitle')}</T>
          {o.refundedAmountKzt !== null ? (
            <T color="textMuted">
              {t('payments.refunded', { amount: formatKzt(o.refundedAmountKzt, locale) })}
            </T>
          ) : null}
        </Card>
      ) : null}
    </Screen>
  );
}
