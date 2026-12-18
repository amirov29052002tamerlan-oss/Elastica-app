import { spacing } from '@elastica/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { APP_VERSION } from '../../src/config';
import { auth, useAuth } from '../../src/data/auth';
import { useAppConfig, useGoals, useStats, useUpdateMe } from '../../src/data/queries';
import { whatsappUrl } from '../../src/features/BuySheet';
import { useLoc } from '../../src/lib/hooks';
import { formatPhone } from '../../src/lib/phone';
import { setLocale } from '../../src/i18n';
import {
  Card,
  Chip,
  ListRow,
  Screen,
  Section,
  Segmented,
  SkeletonCard,
  T,
  useTheme,
} from '../../src/ui';

export default function ProfileScreen() {
  const { t } = useTranslation();
  const loc = useLoc();
  const router = useRouter();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const stats = useStats();
  const goals = useGoals();
  const contacts = useAppConfig().data?.contacts;
  const update = useUpdateMe();

  const goalNames = (user?.goals ?? [])
    .map((code) => goals.data?.find((g) => g.code === code))
    .filter(Boolean)
    .map((g) => loc(g!.nameRu, g!.nameKk))
    .join(', ');

  return (
    <Screen
      title={t('profile.title')}
      onRefresh={() => void stats.refetch()}
      refreshing={stats.isRefetching}
    >
      <View style={{ gap: 2 }}>
        <T variant="title">{[user?.firstName, user?.lastName].filter(Boolean).join(' ')}</T>
        {user?.phone ? <T color="textMuted">{formatPhone(user.phone.slice(2))}</T> : null}
      </View>

      {/* stats from check-ins */}
      <T variant="caption" color="textMuted" accessibilityRole="header">
        {t('profile.stats').toUpperCase()}
      </T>
      {stats.isPending && !stats.data ? (
        <SkeletonCard />
      ) : stats.data && stats.data.total > 0 ? (
        <Card testID="stats">
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Stat value={stats.data.month} label={t('profile.month')} />
            <Stat value={stats.data.total} label={t('profile.total')} />
            <Stat value={stats.data.streakWeeks} label={t('profile.streak')} accent />
          </View>
          {stats.data.bestStreakWeeks > stats.data.streakWeeks ? (
            <T variant="caption" color="textMuted">
              {t('profile.bestStreak', { count: stats.data.bestStreakWeeks })}
            </T>
          ) : null}
          {stats.data.favorites.length ? (
            <>
              <T variant="label">{t('profile.favorites')}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {stats.data.favorites.map((f) => (
                  <Chip key={f.classTypeId} label={`${loc(f.nameRu, f.nameKk)} · ${f.count}`} />
                ))}
              </View>
            </>
          ) : null}
        </Card>
      ) : (
        <Card>
          <T color="textMuted">{t('profile.noStats')}</T>
        </Card>
      )}

      <Section>
        <ListRow title={t('profile.myBookings')} onPress={() => router.push('/bookings')} />
        <ListRow title={t('profile.personal')} onPress={() => router.push('/profile/edit')} />
        <ListRow
          testID="profile-goals"
          title={t('profile.goals')}
          value={goalNames}
          onPress={() => router.push('/goals')}
        />
        <ListRow
          title={t('profile.notifications')}
          onPress={() => router.push('/profile/notifications')}
        />
        <ListRow
          testID="profile-payments"
          title={t('profile.payments')}
          onPress={() => router.push('/payments')}
        />
      </Section>

      <Section title={t('profile.language')}>
        <View style={{ padding: spacing.sm }}>
          <Segmented<'ru' | 'kk'>
            value={user?.locale ?? 'ru'}
            onChange={(l) => {
              setLocale(l);
              update.mutate({ locale: l });
            }}
            items={[
              { key: 'ru', label: t('profile.languageRu') },
              { key: 'kk', label: t('profile.languageKk') },
            ]}
          />
        </View>
      </Section>

      <Section title={t('profile.contact')}>
        {contacts?.whatsapp ? (
          <ListRow
            title={t('profile.whatsapp')}
            onPress={() => void Linking.openURL(whatsappUrl(contacts.whatsapp!))}
          />
        ) : null}
        {contacts?.phone ? (
          <ListRow
            title={t('profile.call')}
            onPress={() => void Linking.openURL(`tel:${contacts.phone}`)}
          />
        ) : null}
        {contacts?.instagram ? (
          <ListRow
            title={t('profile.instagram')}
            onPress={() =>
              void Linking.openURL(`https://instagram.com/${contacts.instagram!.replace(/^@/, '')}`)
            }
          />
        ) : null}
        {contacts?.twoGisUrl ? (
          <ListRow
            title={t('profile.twoGis')}
            onPress={() => void Linking.openURL(contacts.twoGisUrl!)}
          />
        ) : null}
      </Section>

      <Section>
        <ListRow title={t('profile.rules')} onPress={() => router.push('/legal/studio_rules')} />
        <ListRow title={t('profile.privacy')} onPress={() => router.push('/legal/privacy')} />
        <ListRow title={t('profile.offer')} onPress={() => router.push('/legal/offer')} />
      </Section>

      <Section>
        <ListRow
          testID="logout"
          title={t('profile.logout')}
          onPress={async () => {
            await auth.signOut();
            qc.clear();
          }}
        />
        <ListRow
          testID="delete-account"
          title={t('profile.deleteAccount')}
          danger
          onPress={() => router.push('/delete-account')}
        />
      </Section>
      <T variant="caption" color="textMuted" center>
        {t('profile.version', { version: APP_VERSION })}
      </T>
    </Screen>
  );
}

function Stat({ value, label, accent }: { value: number; label: string; accent?: boolean }) {
  const c = useTheme();
  return (
    <View
      style={{
        flex: 1,
        padding: spacing.sm,
        borderRadius: 16,
        backgroundColor: c.surfaceMuted,
        gap: 2,
      }}
    >
      <T variant="h1" color={accent ? 'accent' : 'text'}>
        {value}
      </T>
      <T variant="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}
