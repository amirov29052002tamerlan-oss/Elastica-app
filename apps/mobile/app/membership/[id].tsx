import { spacing } from '@elastica/shared';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useMembershipHistory } from '../../src/data/queries';
import { useLoc, useTz } from '../../src/lib/hooks';
import { formatDate, formatTime } from '../../src/lib/time';
import { Card, EmptyState, Screen, SkeletonCard, T } from '../../src/ui';

/** Ledger of one membership: date, class, action (списано / возвращено / сгорело / корректировка). */
export default function MembershipHistoryScreen() {
  const { t } = useTranslation();
  const loc = useLoc();
  const tz = useTz();
  const { id } = useLocalSearchParams<{ id: string }>();
  const history = useMembershipHistory(id);
  const rows = history.data ?? [];

  const label = (op: string, comment: string | null) =>
    op === 'debit' && (comment === 'late_cancel' || comment === 'no_show')
      ? t(`memberships.op.${comment}`)
      : t(`memberships.op.${op}`);

  return (
    <Screen
      back
      title={t('memberships.historyTitle')}
      onRefresh={() => void history.refetch()}
      refreshing={history.isRefetching}
    >
      {history.isPending && !history.data ? (
        <SkeletonCard lines={5} />
      ) : !rows.length ? (
        <EmptyState title={t('memberships.historyEmpty')} />
      ) : (
        rows.map((r) => (
          <Card key={r.id} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="label" bold>
                {label(r.op, r.comment)}
              </T>
              <T variant="caption" color="textMuted">
                {formatDate(r.createdAt, tz)} {formatTime(r.createdAt, tz)}
                {r.session
                  ? ` · ${loc(r.session.classTypeNameRu, r.session.classTypeNameKk)}, ${formatDate(r.session.startsAt, tz)}`
                  : ''}
              </T>
              {r.op === 'manual_adjust' && r.comment ? <T variant="caption">{r.comment}</T> : null}
            </View>
            {r.deltaVisits !== 0 ? (
              <T variant="title" color={r.deltaVisits > 0 ? 'success' : 'text'}>
                {r.deltaVisits > 0 ? `+${r.deltaVisits}` : r.deltaVisits}
              </T>
            ) : r.deltaDays !== 0 ? (
              <T color="textMuted">{t('common.days', { count: Math.abs(r.deltaDays) })}</T>
            ) : null}
          </Card>
        ))
      )}
    </Screen>
  );
}
