import { formatKzt, spacing } from '@elastica/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { usePendingOrder } from '../../src/data/pending-order';
import { useAppConfig, useCatalog, useClassTypes, useCreateOrder } from '../../src/data/queries';
import { errorKey } from '../../src/lib/errors';
import { useLoc, useLocale } from '../../src/lib/hooks';
import { Button, Card, EmptyState, Screen, SkeletonCard, T, toast } from '../../src/ui';

const newKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Итог покупки (CLAUDE.md, «Оплата», step 1): what is bought, the total, the offer, and
 * «Оплатить в Kaspi». The price shown comes from the catalog; the server takes it from there too.
 */
export default function CheckoutScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const loc = useLoc();
  const locale = useLocale();
  const { typeId } = useLocalSearchParams<{ typeId: string }>();
  const catalog = useCatalog();
  const classTypes = useClassTypes();
  const config = useAppConfig().data;
  const [key] = useState(newKey);
  const create = useCreateOrder(key);
  const setPending = usePendingOrder((s) => s.set);

  const type = catalog.data?.find((m) => m.id === typeId);
  if (!type) {
    return (
      <Screen back title={t('checkout.title')}>
        {catalog.isPending ? (
          <SkeletonCard lines={5} />
        ) : (
          <EmptyState title={t('checkout.notFound')} />
        )}
      </Screen>
    );
  }

  const names =
    type.classTypeIds.length && classTypes.data && type.classTypeIds.length < classTypes.data.length
      ? type.classTypeIds
          .map((id) => classTypes.data!.find((c) => c.id === id))
          .filter(Boolean)
          .map((c) => loc(c!.nameRu, c!.nameKk))
          .join(', ')
      : t('memberships.allClassTypes');

  const pay = () =>
    create.mutate(type.id, {
      onSuccess: (order) => {
        setPending({ id: order.id, number: order.number });
        if (order.paymentUrl) void Linking.openURL(order.paymentUrl);
        router.replace(`/order/${order.id}`);
      },
      onError: (e) => toast.error(t(errorKey(e))),
    });

  return (
    <Screen
      back
      title={t('checkout.title')}
      footer={
        <View style={{ gap: spacing.sm }}>
          <Button
            testID="pay-kaspi"
            variant="kaspi"
            title={t('checkout.payKaspi')}
            loading={create.isPending}
            onPress={pay}
            accessibilityHint={t('checkout.payHint')}
          />
        </View>
      }
    >
      <Card>
        <T variant="title">{loc(type.nameRu, type.nameKk)}</T>
        <T color="textMuted">
          {type.visitsCount === null
            ? t('memberships.unlimited')
            : t('common.visits', { count: type.visitsCount })}{' '}
          · {t('common.days', { count: type.validityDays })}
        </T>
        <T variant="caption" color="textMuted">
          {t('memberships.classTypes', { list: names })}
        </T>
        {type.freezeDaysAllowed > 0 ? (
          <T variant="caption" color="textMuted">
            {t('catalog.freeze', { days: type.freezeDaysAllowed })}
          </T>
        ) : null}
        <T variant="caption" color="textMuted">
          {t(`checkout.activation.${type.activation}`)}
        </T>
      </Card>

      <Card>
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}
        >
          <T variant="label">{t('checkout.total')}</T>
          <T variant="h1" testID="checkout-total">
            {formatKzt(type.priceKzt, locale)}
          </T>
        </View>
        {type.pricePerVisitKzt !== null && type.visitsCount !== 1 ? (
          <T color="accent" bold>
            {t('catalog.perVisit', { price: formatKzt(type.pricePerVisitKzt, locale) })}
          </T>
        ) : null}
      </Card>

      <T variant="caption" color="textMuted">
        {config?.paymentManual ? t('checkout.manualHint') : t('checkout.payHint')}
      </T>
      <T variant="caption" color="textMuted">
        {t('checkout.offer')}
      </T>
      <Button
        variant="ghost"
        title={t('checkout.offerLink')}
        onPress={() => router.push('/legal/offer')}
      />
    </Screen>
  );
}
