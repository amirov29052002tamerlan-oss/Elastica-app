import { spacing } from '@elastica/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAuth } from '../../src/data/auth';
import { useGoals, useUpdateMe } from '../../src/data/queries';
import { errorKey } from '../../src/lib/errors';
import { useLoc } from '../../src/lib/hooks';
import { Button, Chip, Screen, Skeleton, T, toast } from '../../src/ui';

/** «Ваша цель»: optional step after the first login, also opened from the profile. */
export default function GoalsScreen() {
  const { t } = useTranslation();
  const loc = useLoc();
  const router = useRouter();
  const { first } = useLocalSearchParams<{ first?: string }>();
  const onboarding = first === '1';
  const goals = useGoals();
  const update = useUpdateMe();
  const [picked, setPicked] = useState<string[]>(useAuth.getState().user?.goals ?? []);

  const done = () => (onboarding ? router.replace('/') : router.back());
  const toggle = (code: string) =>
    setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]));

  return (
    <Screen
      back={!onboarding}
      title={t('onboarding.goalsTitle')}
      footer={
        <>
          <Button
            testID="goals-save"
            title={onboarding ? t('common.continue') : t('common.save')}
            loading={update.isPending}
            onPress={() =>
              update.mutate(
                { goals: picked },
                {
                  onSuccess: () => {
                    if (!onboarding) toast.success(t('profile.saved'));
                    done();
                  },
                },
              )
            }
          />
          {onboarding ? (
            <Button testID="goals-skip" variant="ghost" title={t('common.skip')} onPress={done} />
          ) : null}
        </>
      }
    >
      <T color="textMuted">{t('onboarding.goalsHint')}</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {goals.data
          ? goals.data.map((g) => (
              <Chip
                key={g.code}
                testID={`goal-${g.code}`}
                label={loc(g.nameRu, g.nameKk)}
                selected={picked.includes(g.code)}
                onPress={() => toggle(g.code)}
              />
            ))
          : Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} width={110} height={40} r={20} />
            ))}
      </View>
      {update.error ? <T color="danger">{t(errorKey(update.error))}</T> : null}
    </Screen>
  );
}
