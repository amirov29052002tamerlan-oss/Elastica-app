import type { MembershipType } from '@elastica/api-client';
import { formatKzt, spacing } from '@elastica/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  useAppConfig,
  useCatalog,
  useClassTypes,
  useFreeze,
  useMyMemberships,
  useUnfreeze,
} from '../../src/data/queries';
import { BuySheet } from '../../src/features/BuySheet';
import { MembershipCard } from '../../src/features/MembershipCard';
import { errorCode, errorKey } from '../../src/lib/errors';
import { useLoc, useLocale } from '../../src/lib/hooks';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Screen,
  Segmented,
  Sheet,
  SkeletonCard,
  T,
  TextField,
  toast,
} from '../../src/ui';

type Tab = 'mine' | 'catalog';

export default function MembershipsScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ tab?: Tab; classTypeId?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab ?? 'mine');
  const [fitFor, setFitFor] = useState<string | undefined>(params.classTypeId);
  useEffect(() => {
    if (params.tab) setTab(params.tab);
    setFitFor(params.classTypeId);
  }, [params.tab, params.classTypeId]);

  return (
    <Screen title={t('memberships.title')}>
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        items={[
          { key: 'mine', label: t('memberships.mine') },
          { key: 'catalog', label: t('memberships.catalog') },
        ]}
      />
      {tab === 'mine' ? (
        <Mine onBuy={() => setTab('catalog')} />
      ) : (
        <Catalog fitFor={fitFor} onShowAll={() => setFitFor(undefined)} />
      )}
    </Screen>
  );
}

function Mine({ onBuy }: { onBuy: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const list = useMyMemberships();
  const freeze = useFreeze();
  const unfreeze = useUnfreeze();
  const [freezeId, setFreezeId] = useState<string | null>(null);
  const [days, setDays] = useState('7');
  if (list.isPending && !list.data) return <SkeletonCard />;
  if (!list.data?.length)
    return (
      <EmptyState
        title={t('memberships.empty')}
        action={t('memberships.emptyAction')}
        onAction={onBuy}
      />
    );
  const target = list.data.find((m) => m.id === freezeId);
  const leftDays = target ? target.freezeDaysAllowed - target.freezeDaysUsed : 0;
  const n = Number(days);

  return (
    <>
      {list.data.map((m) => (
        <MembershipCard key={m.id} m={m}>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {m.status === 'active' && m.freezeDaysAllowed - m.freezeDaysUsed > 0 ? (
              <Button
                variant="secondary"
                title={t('memberships.freeze')}
                onPress={() => setFreezeId(m.id)}
                style={{ flex: 1 }}
              />
            ) : null}
            {m.status === 'frozen' ? (
              <Button
                variant="secondary"
                title={t('memberships.unfreeze')}
                loading={unfreeze.isPending}
                onPress={() =>
                  unfreeze.mutate(m.id, { onError: (e) => toast.error(t(errorKey(e))) })
                }
                style={{ flex: 1 }}
              />
            ) : null}
            <Button
              variant="ghost"
              title={t('memberships.history')}
              onPress={() => router.push(`/membership/${m.id}`)}
              style={{ flex: 1 }}
            />
          </View>
        </MembershipCard>
      ))}
      <Sheet
        visible={!!target}
        onClose={() => setFreezeId(null)}
        title={t('memberships.freezeTitle')}
      >
        <T color="textMuted">
          {t('memberships.freezeHint', { days: t('common.days', { count: leftDays }) })}
        </T>
        <TextField
          label={t('memberships.freezeDays')}
          value={days}
          onChangeText={(v) => setDays(v.replace(/\D/g, '').slice(0, 3))}
          keyboardType="number-pad"
        />
        <Button
          title={t('memberships.freeze')}
          disabled={!(n >= 1 && n <= leftDays)}
          loading={freeze.isPending}
          onPress={() =>
            target &&
            freeze.mutate(
              { id: target.id, days: n },
              {
                onSuccess: () => {
                  setFreezeId(null);
                  toast.success(t('memberships.freezeDone'));
                },
                onError: (e) =>
                  toast.error(
                    errorCode(e) === 'FREEZE_HAS_BOOKINGS'
                      ? t('memberships.freezeHasBookings')
                      : t(errorKey(e)),
                  ),
              },
            )
          }
        />
      </Sheet>
    </>
  );
}

function Catalog({ fitFor, onShowAll }: { fitFor?: string; onShowAll: () => void }) {
  const { t } = useTranslation();
  const loc = useLoc();
  const locale = useLocale();
  const router = useRouter();
  const catalog = useCatalog();
  const classTypes = useClassTypes();
  const onlineSale = useAppConfig().data?.onlineSaleEnabled ?? true;
  // online sale off: «contact the studio» sheet instead of the checkout
  const [buying, setBuying] = useState<MembershipType | null>(null);
  if (catalog.isPending && !catalog.data) return <SkeletonCard />;
  const all = catalog.data ?? [];
  const list = fitFor
    ? all.filter((m) => !m.classTypeIds.length || m.classTypeIds.includes(fitFor))
    : all;
  const fitName = fitFor ? classTypes.data?.find((c) => c.id === fitFor) : undefined;
  const names = (ids: string[]) =>
    ids.length && classTypes.data && ids.length < classTypes.data.length
      ? ids
          .map((id) => classTypes.data!.find((c) => c.id === id))
          .filter(Boolean)
          .map((c) => loc(c!.nameRu, c!.nameKk))
          .join(', ')
      : t('memberships.allClassTypes');

  const card = (m: MembershipType) => (
    <Card key={m.id} testID={`type-${m.id}`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
        <T variant="title" style={{ flex: 1 }}>
          {loc(m.nameRu, m.nameKk)}
        </T>
        {m.badge ? (
          <Chip label={t(`catalog.badge.${m.badge}`, { defaultValue: m.badge })} tone="accent" />
        ) : null}
      </View>
      <T variant="h1">{formatKzt(m.priceKzt, locale)}</T>
      <T color="textMuted">
        {m.visitsCount === null
          ? t('memberships.unlimited')
          : t('common.visits', { count: m.visitsCount })}{' '}
        · {t('common.days', { count: m.validityDays })}
      </T>
      {m.pricePerVisitKzt !== null && m.visitsCount !== 1 ? (
        <T color="accent" bold>
          {t('catalog.perVisit', { price: formatKzt(m.pricePerVisitKzt, locale) })}
        </T>
      ) : null}
      <T variant="caption" color="textMuted">
        {t('memberships.classTypes', { list: names(m.classTypeIds) })}
      </T>
      {m.freezeDaysAllowed > 0 ? (
        <T variant="caption" color="textMuted">
          {t('catalog.freeze', { days: m.freezeDaysAllowed })}
        </T>
      ) : null}
      {loc(m.descriptionRu, m.descriptionKk) ? (
        <T variant="caption">{loc(m.descriptionRu, m.descriptionKk)}</T>
      ) : null}
      <Button
        testID={`buy-${m.id}`}
        title={t('catalog.buy')}
        onPress={() => (onlineSale ? router.push(`/checkout/${m.id}`) : setBuying(m))}
      />
    </Card>
  );

  const trial = list.filter((m) => m.isTrial || m.visitsCount === 1);
  const regular = list.filter((m) => !trial.includes(m));
  return (
    <>
      {fitFor ? (
        <View style={{ gap: spacing.xs }}>
          <T variant="label">
            {t('catalog.fitsFor', { name: fitName ? loc(fitName.nameRu, fitName.nameKk) : '' })}
          </T>
          <Button variant="ghost" title={t('catalog.showAll')} onPress={onShowAll} />
        </View>
      ) : null}
      {!list.length ? <EmptyState title={t('catalog.empty')} /> : null}
      {trial.length ? (
        <T variant="caption" color="textMuted" accessibilityRole="header">
          {t('catalog.trial').toUpperCase()}
        </T>
      ) : null}
      {trial.map(card)}
      {regular.length ? (
        <T variant="caption" color="textMuted" accessibilityRole="header">
          {t('catalog.regular').toUpperCase()}
        </T>
      ) : null}
      {regular.map(card)}
      <BuySheet
        visible={!!buying}
        onClose={() => setBuying(null)}
        typeName={buying ? loc(buying.nameRu, buying.nameKk) : undefined}
      />
    </>
  );
}
