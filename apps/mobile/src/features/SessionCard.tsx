import type { Session } from '@elastica/api-client';
import { spacing } from '@elastica/shared';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { suitsGoals } from '../lib/schedule';
import { formatTime } from '../lib/time';
import { useLoc, useTz } from '../lib/hooks';
import { Avatar, Card, Chip, T, useTheme } from '../ui';

/** One class in the schedule: time, class type, trainer, room, level and live free seats. */
export function SessionCard({ s, goals }: { s: Session; goals: readonly string[] }) {
  const { t } = useTranslation();
  const loc = useLoc();
  const tz = useTz();
  const c = useTheme();
  const router = useRouter();
  const trainer = [s.trainer.firstName, s.trainer.lastName].filter(Boolean).join(' ');
  const name = loc(s.classType.nameRu, s.classType.nameKk);
  const full = s.free <= 0;
  const time = formatTime(s.startsAt, tz);
  return (
    <Card
      testID={`session-${s.id}`}
      onPress={() => router.push(`/session/${s.id}`)}
      accessibilityLabel={`${time}, ${name}, ${trainer}, ${full ? t('schedule.noSeats') : t('schedule.freeSeats', { free: s.free, capacity: s.capacity })}`}
      style={{ flexDirection: 'row', gap: spacing.md }}
    >
      <View style={styles.timeCol}>
        <T variant="title">{time}</T>
        <T variant="caption" color="textMuted">
          {t('common.durationMin', { count: s.durationMin })}
        </T>
      </View>
      <View style={[styles.bar, { backgroundColor: s.classType.color }]} />
      <View style={{ flex: 1, gap: 6 }}>
        <T variant="label" bold numberOfLines={2}>
          {name}
        </T>
        <View style={styles.row}>
          <Avatar uri={s.trainer.photoUrl} name={trainer} size={24} />
          <T variant="caption" color="textMuted" numberOfLines={1} style={{ flex: 1 }}>
            {trainer} · {s.room.name}
            {s.level ? ` · ${t(`level.${s.level}`, { defaultValue: s.level })}` : ''}
          </T>
        </View>
        <View style={[styles.row, { flexWrap: 'wrap' }]}>
          {s.myBookingId ? (
            <Chip label={t('schedule.booked')} tone="success" />
          ) : (
            <T variant="caption" bold color={full ? 'danger' : s.free <= 2 ? 'warning' : 'success'}>
              {full
                ? t('schedule.noSeats')
                : t('schedule.freeSeats', { free: s.free, capacity: s.capacity })}
            </T>
          )}
          {suitsGoals(s, goals) ? <Chip label={t('schedule.suitsYou')} tone="accent" /> : null}
        </View>
      </View>
      <T color="textMuted" style={{ alignSelf: 'center' }}>
        ›
      </T>
      {full && !s.myBookingId ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: 24, backgroundColor: c.background, opacity: 0.25 },
          ]}
          pointerEvents="none"
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  timeCol: { width: 64, gap: 2 },
  bar: { width: 4, borderRadius: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
