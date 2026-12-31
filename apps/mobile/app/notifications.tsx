import type { Notification } from '@elastica/api-client';
import { spacing } from '@elastica/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { openTarget } from '../src/data/open-target';
import { useNotifications, useReadAll } from '../src/data/queries';
import { useTz } from '../src/lib/hooks';
import { pushRoute } from '../src/lib/push-route';
import { formatDate, formatTime } from '../src/lib/time';
import { Card, Chip, EmptyState, Screen, SkeletonCard, T } from '../src/ui';

const target = (n: Notification) => pushRoute({ ...n.data, type: n.type });

/** The bell on Home: every message of the studio with its full text, newest first. */
export default function InboxScreen() {
  const { t } = useTranslation();
  const tz = useTz();
  const router = useRouter();
  const list = useNotifications();
  const { mutate: readAll } = useReadAll();
  const rows = list.data ?? [];

  // The full texts are on the screen, so opening it reads them all. «Новое» stays until the
  // client leaves. Only a fresh answer counts: the copy saved on the phone may be outdated.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const data = list.isFetchedAfterMount ? list.data : undefined;
  useEffect(() => {
    const unread = data?.filter((n) => !n.readAt).map((n) => n.id) ?? [];
    if (!unread.length) return;
    setFresh((prev) => new Set([...prev, ...unread]));
    readAll();
  }, [data, readAll]);

  return (
    <Screen
      back
      title={t('inbox.title')}
      onRefresh={() => void list.refetch()}
      refreshing={list.isRefetching}
    >
      {list.isPending && !list.data ? (
        <SkeletonCard lines={4} />
      ) : !rows.length ? (
        <EmptyState
          title={t('inbox.empty')}
          action={t('inbox.emptyAction')}
          onAction={() => router.push('/schedule')}
        />
      ) : (
        rows.map((n) => {
          const to = target(n);
          return (
            <Card
              key={n.id}
              testID={`notification-${n.type}`}
              onPress={to ? () => openTarget(to) : undefined}
            >
              <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
                <T variant="label" bold style={{ flex: 1 }}>
                  {n.title}
                </T>
                {fresh.has(n.id) ? <Chip label={t('inbox.unread')} tone="success" /> : null}
              </View>
              <T>{n.body}</T>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T variant="caption" color="textMuted">
                  {formatDate(n.createdAt, tz)}, {formatTime(n.createdAt, tz)}
                </T>
                {to ? (
                  <T variant="caption" color="accent" bold>
                    {t('inbox.open')}
                  </T>
                ) : null}
              </View>
            </Card>
          );
        })
      )}
    </Screen>
  );
}
