import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { usePendingOrder } from '../data/pending-order';
import { useOrder } from '../data/queries';
import { keepPending } from '../lib/order';
import { Button, Card, T } from '../ui';

/** Home: «Ожидаем оплату заказа E-123456» while an order opened in Kaspi is not settled. */
export function PendingOrderCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const pending = usePendingOrder();
  const order = useOrder(pending.order?.id);
  const keep = keepPending(pending.order, order.data, Date.now());
  useEffect(() => {
    if (pending.order && !keep) pending.set(null);
  }, [pending, keep]);
  if (!pending.order || !keep) return null;
  return (
    <Card testID="pending-order" onPress={() => router.push(`/order/${pending.order!.id}`)}>
      <T variant="label" bold>
        {t('order.pendingCard', { number: pending.order.number })}
      </T>
      <Button
        variant="secondary"
        title={t('order.open')}
        onPress={() => router.push(`/order/${pending.order!.id}`)}
      />
    </Card>
  );
}
