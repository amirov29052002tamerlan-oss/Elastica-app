import { formatKzt, spacing } from '@elastica/shared';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useMyOrders } from '../src/data/queries';
import { useLoc, useLocale, useTz } from '../src/lib/hooks';
import { formatDate } from '../src/lib/time';
import { Card, Chip, EmptyState, Screen, SkeletonCard, T } from '../src/ui';

/** Профиль → «История оплат»: online orders and sales in the studio, newest first. */
export default function PaymentsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const loc = useLoc();
  const locale = useLocale();
  const tz = useTz();
  const orders = useMyOrders();
  const rows = orders.data ?? [];

  return (
    <Screen
      back
      title={t('payments.title')}
      onRefresh={() => void orders.refetch()}
      refreshing={orders.isRefetching}
    >
      {orders.isPending && !orders.data ? (
        <SkeletonCard lines={4} />
      ) : !rows.length ? (
        <EmptyState
          title={t('payments.empty')}
          action={t('payments.emptyAction')}
          onAction={() => router.push({ pathname: '/memberships', params: { tab: 'catalog' } })}
        />
      ) : (
        rows.map((o) => (
          <Card
            key={o.id}
            testID={`payment-${o.number}`}
            onPress={() => router.push(`/order/${o.id}`)}
          >
            <View
              style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}
            >
              <T variant="label" bold style={{ flex: 1 }}>
                {loc(o.typeNameRu, o.typeNameKk)}
              </T>
              <T variant="label" bold>
                {formatKzt(o.amountKzt, locale)}
              </T>
            </View>
            <T variant="caption" color="textMuted" selectable>
              {t('payments.number', { number: o.number })} ·{' '}
              {formatDate(o.paidAt ?? o.createdAt, tz)} · {t(`payments.provider.${o.provider}`)}
            </T>
            <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
              <Chip
                label={t(`payments.status.${o.status}`)}
                tone={o.status === 'paid' ? 'success' : 'default'}
              />
              {o.refundedAmountKzt !== null ? (
                <T variant="caption" color="textMuted">
                  {t('payments.refunded', { amount: formatKzt(o.refundedAmountKzt, locale) })}
                </T>
              ) : null}
            </View>
          </Card>
        ))
      )}
    </Screen>
  );
}
