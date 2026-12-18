import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../src/data/auth';
import { useUpdateMe } from '../../src/data/queries';
import { errorKey } from '../../src/lib/errors';
import { parseBirthDate } from '../../src/lib/phone';
import { Button, Screen, T, TextField, toast } from '../../src/ui';

const toInput = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '');

export default function EditProfileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const update = useUpdateMe();
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [birth, setBirth] = useState(toInput(user?.birthDate));
  const birthDate = birth.trim() ? parseBirthDate(birth) : null;
  const birthError = birth.trim() && !birthDate ? t('onboarding.invalidDate') : null;
  return (
    <Screen
      back
      title={t('profile.personal')}
      footer={
        <Button
          title={t('common.save')}
          disabled={!firstName.trim() || !lastName.trim() || !!birthError}
          loading={update.isPending}
          onPress={() =>
            update.mutate(
              { firstName: firstName.trim(), lastName: lastName.trim(), birthDate },
              {
                onSuccess: () => {
                  toast.success(t('profile.saved'));
                  router.back();
                },
              },
            )
          }
        />
      }
    >
      <TextField label={t('onboarding.firstName')} value={firstName} onChangeText={setFirstName} />
      <TextField label={t('onboarding.lastName')} value={lastName} onChangeText={setLastName} />
      <TextField
        label={t('onboarding.birthDate')}
        placeholder={t('onboarding.birthDateHint')}
        value={birth}
        onChangeText={setBirth}
        keyboardType="numbers-and-punctuation"
        error={birthError}
      />
      {update.error ? <T color="danger">{t(errorKey(update.error))}</T> : null}
    </Screen>
  );
}
