import type { Membership } from '@elastica/api-client';
import { spacing } from '@elastica/shared';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useLoc, useTz } from '../lib/hooks';
import { formatShortDate } from '../lib/time';
import { Card, Chip, RingProgress, T } from '../ui';

const STATUS_TONE = {
  active: 'success',
  frozen: 'warning',
  pending_activation: 'accent',
  expired: 'default',
  cancelled: 'default',
} as const;

/** «Осталось 7 из 12 занятий», ring, «действует до 15.01», «1 занятие забронировано». */
export function MembershipCard({
  m,
  onPress,
  children,
}: {
  m: Membership;
  onPress?: () => void;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const loc = useLoc();
  const tz = useTz();
  const unlimited = m.visitsTotal === null;
  const left = m.visitsLeft ?? 0;
  const total = m.visitsTotal ?? 0;
  return (
    <Card onPress={onPress} testID={`membership-${m.id}`}>
      <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
        <RingProgress
          value={unlimited ? 1 : total ? left / total : 0}
          label={unlimited ? t('home.unlimited') : t('memberships.left', { left, total })}
        >
          <T variant="title">{unlimited ? '∞' : left}</T>
          {!unlimited ? (
            <T variant="caption" color="textMuted">
              / {total}
            </T>
          ) : null}
        </RingProgress>
        <View style={{ flex: 1, gap: 4 }}>
          <T variant="label" bold>
            {loc(m.nameRu, m.nameKk)}
          </T>
          <T color="textMuted">
            {unlimited ? t('home.unlimited') : t('memberships.left', { left, total })}
          </T>
          {m.status === 'pending_activation' ? (
            <T variant="caption" color="textMuted">
              {t('memberships.notActivated')}
            </T>
          ) : m.status === 'frozen' && m.frozenUntil ? (
            <T variant="caption" color="warning">
              {t('memberships.frozenUntil', { date: formatShortDate(m.frozenUntil, tz) })}
            </T>
          ) : m.expiresAt ? (
            <T variant="caption" color="textMuted">
              {t('memberships.validUntil', { date: formatShortDate(m.expiresAt, tz) })}
            </T>
          ) : null}
          {m.reserved > 0 ? (
            <T variant="caption" color="accent">
              {t('home.reserved', { count: m.reserved })}
            </T>
          ) : null}
          <Chip label={t(`memberships.status.${m.status}`)} tone={STATUS_TONE[m.status]} />
        </View>
      </View>
      {children}
    </Card>
  );
}
