import {
  addDays,
  DAYPARTS,
  type Daypart,
  radius,
  spacing,
  zonedDate,
  zonedTimeToUtc,
} from '@elastica/shared';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useAuth } from '../../src/data/auth';
import { useLiveSeats } from '../../src/data/live';
import { useAppConfig, useClassTypes, useSessions, useTrainers } from '../../src/data/queries';
import { SessionCard } from '../../src/features/SessionCard';
import { useLoc, useLocale, useNow, useTz } from '../../src/lib/hooks';
import {
  EMPTY_FILTERS,
  type ScheduleFilters,
  activeFilterCount,
  sessionsForDay,
} from '../../src/lib/schedule';
import { dayStrip } from '../../src/lib/time';
import {
  Button,
  Checkbox,
  Chip,
  EmptyState,
  Screen,
  Sheet,
  SkeletonCard,
  T,
  useTheme,
} from '../../src/ui';

const DAYPART_KEY: Record<Daypart, string> = {
  morning: 'schedule.daypartMorning',
  day: 'schedule.daypartDay',
  evening: 'schedule.daypartEvening',
};

export default function ScheduleScreen() {
  const { t } = useTranslation();
  const loc = useLoc();
  const locale = useLocale();
  const tz = useTz();
  const c = useTheme();
  const now = useNow(60_000);
  const config = useAppConfig().data;
  const userGoals = useAuth((s) => s.user?.goals);
  const goals = useMemo(() => userGoals ?? [], [userGoals]);
  const windowDays = config?.bookingWindowDays ?? 14;

  const today = zonedDate(now, tz);
  const days = useMemo(
    () => dayStrip(zonedTimeToUtc(today, '12:00', tz), tz, windowDays, locale),
    [today, tz, windowDays, locale],
  );
  const [date, setDate] = useState(today);
  const [filters, setFilters] = useState<ScheduleFilters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<ScheduleFilters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);

  // one request for the whole booking window, stable for the day
  const from = zonedTimeToUtc(today, '00:00', tz).toISOString();
  const to = zonedTimeToUtc(addDays(today, windowDays), '00:00', tz).toISOString();
  const sessions = useSessions(from, to);
  const classTypes = useClassTypes();
  const trainers = useTrainers();

  const list = useMemo(
    () =>
      sessionsForDay(sessions.data ?? [], date, tz, filters, goals).filter(
        (s) => new Date(s.endsAt) > now,
      ),
    [sessions.data, date, tz, filters, goals, now],
  );
  useLiveSeats(useMemo(() => list.map((s) => s.id), [list]));

  const count = activeFilterCount(filters);
  const toggle = <K extends 'classTypeIds' | 'trainerIds' | 'dayparts'>(
    key: K,
    v: ScheduleFilters[K][number],
  ) =>
    setDraft((d) => {
      const arr = d[key] as string[];
      return { ...d, [key]: arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v] };
    });

  return (
    <Screen
      title={t('schedule.title')}
      scroll={false}
      right={
        <Button
          testID="filters"
          variant="secondary"
          title={count ? `${t('schedule.filters')} · ${count}` : t('schedule.filters')}
          onPress={() => {
            setDraft(filters);
            setShowFilters(true);
          }}
          style={{ minHeight: 40, paddingHorizontal: spacing.md }}
        />
      }
    >
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: spacing.sm }}
        >
          {days.map((d) => {
            const on = d.date === date;
            return (
              <Pressable
                key={d.date}
                testID={`day-${d.date}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setDate(d.date)}
                style={[
                  styles.day,
                  {
                    backgroundColor: on ? c.accent : c.surface,
                    borderColor: on ? c.accent : c.border,
                  },
                ]}
              >
                <T variant="caption" color={on ? 'accentText' : 'textMuted'}>
                  {d.weekday}
                </T>
                <T variant="title" color={on ? 'accentText' : 'text'}>
                  {d.day}
                </T>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <ScrollView
        contentContainerStyle={{ gap: spacing.sm, paddingBottom: spacing.xl }}
        style={{ flex: 1 }}
      >
        {sessions.isPending && !sessions.data ? (
          [1, 2, 3].map((i) => <SkeletonCard key={i} />)
        ) : list.length ? (
          list.map((s) => <SessionCard key={s.id} s={s} goals={goals} />)
        ) : (
          <EmptyState
            title={count ? t('schedule.emptyFiltered') : t('schedule.empty')}
            action={count ? t('schedule.resetFilters') : undefined}
            onAction={() => setFilters(EMPTY_FILTERS)}
          />
        )}
      </ScrollView>

      <Sheet
        visible={showFilters}
        onClose={() => setShowFilters(false)}
        title={t('schedule.filters')}
      >
        <T variant="label">{t('schedule.classType')}</T>
        <View style={styles.chips}>
          {classTypes.data?.map((ct) => (
            <Chip
              key={ct.id}
              label={loc(ct.nameRu, ct.nameKk)}
              selected={draft.classTypeIds.includes(ct.id)}
              onPress={() => toggle('classTypeIds', ct.id)}
            />
          ))}
        </View>
        <T variant="label">{t('schedule.trainer')}</T>
        <View style={styles.chips}>
          {trainers.data?.map((tr) => (
            <Chip
              key={tr.id}
              label={[tr.firstName, tr.lastName].filter(Boolean).join(' ')}
              selected={draft.trainerIds.includes(tr.id)}
              onPress={() => toggle('trainerIds', tr.id)}
            />
          ))}
        </View>
        <T variant="label">{t('schedule.daypart')}</T>
        <View style={styles.chips}>
          {DAYPARTS.map((p) => (
            <Chip
              key={p}
              label={t(DAYPART_KEY[p])}
              selected={draft.dayparts.includes(p)}
              onPress={() => toggle('dayparts', p)}
            />
          ))}
        </View>
        <Checkbox
          testID="only-free"
          checked={draft.onlyFree}
          onChange={(v) => setDraft((d) => ({ ...d, onlyFree: v }))}
          label={t('schedule.onlyFree')}
        />
        {goals.length ? (
          <Checkbox
            checked={draft.myGoal}
            onChange={(v) => setDraft((d) => ({ ...d, myGoal: v }))}
            label={t('schedule.myGoal')}
          />
        ) : null}
        <Button
          testID="filters-apply"
          title={t('schedule.apply')}
          onPress={() => {
            setFilters(draft);
            setShowFilters(false);
          }}
        />
        <Button
          variant="ghost"
          title={t('schedule.resetFilters')}
          onPress={() => setDraft(EMPTY_FILTERS)}
        />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  day: {
    width: 56,
    minHeight: 64,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
