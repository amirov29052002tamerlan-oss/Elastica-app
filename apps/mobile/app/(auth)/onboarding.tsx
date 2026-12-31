import { spacing } from '@elastica/shared';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useAuth } from '../../src/data/auth';
import { useAppConfig, useUpdateMe } from '../../src/data/queries';
import { errorKey } from '../../src/lib/errors';
import { parseBirthDate } from '../../src/lib/phone';
import { Button, Checkbox, Screen, T, TextField } from '../../src/ui';

/** First login: name, optional birth date, consent to personal data and studio rules. */
export default function OnboardingScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const config = useAppConfig();
  const update = useUpdateMe();
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [birth, setBirth] = useState('');
  const [pd, setPd] = useState(false);
  const [rules, setRules] = useState(false);
  const [marketing, setMarketing] = useState(false);
  if (!user) return <Redirect href="/phone" />;

  const birthDate = birth.trim() ? parseBirthDate(birth) : null;
  const birthError = birth.trim() && !birthDate ? t('onboarding.invalidDate') : null;
  const version = (kind: string) =>
    config.data?.legal.find((l) => l.kind === kind)?.version ?? 'unknown';
  const valid = firstName.trim() && lastName.trim() && pd && rules && !birthError;

  const submit = () =>
    update.mutate(
      {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        ...(birthDate ? { birthDate } : {}),
        consentPdVersion: version('pd_consent'),
        rulesVersion: version('studio_rules'),
        marketingConsent: marketing,
      },
      { onSuccess: () => router.replace({ pathname: '/goals', params: { first: '1' } }) },
    );

  const read = (kind: string) => (
    <Button
      variant="ghost"
      title={t('onboarding.read')}
      onPress={() => router.push(`/legal/${kind}`)}
      style={{ paddingHorizontal: spacing.sm }}
    />
  );

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Screen
        title={t('onboarding.profileTitle')}
        footer={
          <Button
            testID="onboarding-continue"
            title={t('common.continue')}
            disabled={!valid}
            loading={update.isPending}
            onPress={submit}
          />
        }
      >
        <TextField
          testID="first-name"
          label={t('onboarding.firstName')}
          value={firstName}
          onChangeText={setFirstName}
          textContentType="givenName"
          autoComplete="given-name"
        />
        <TextField
          testID="last-name"
          label={t('onboarding.lastName')}
          value={lastName}
          onChangeText={setLastName}
          textContentType="familyName"
          autoComplete="family-name"
        />
        <TextField
          label={t('onboarding.birthDate')}
          placeholder={t('onboarding.birthDateHint')}
          value={birth}
          onChangeText={setBirth}
          keyboardType="numbers-and-punctuation"
          error={birthError}
        />
        <View style={{ gap: spacing.xs }}>
          <Checkbox
            testID="consent-pd"
            checked={pd}
            onChange={setPd}
            label={t('onboarding.consentPd')}
            extra={read('pd_consent')}
          />
          <Checkbox
            testID="consent-rules"
            checked={rules}
            onChange={setRules}
            label={t('onboarding.consentRules')}
            extra={read('studio_rules')}
          />
          <Checkbox
            testID="consent-marketing"
            checked={marketing}
            onChange={setMarketing}
            label={t('onboarding.consentMarketing')}
          />
        </View>
        {update.error ? <T color="danger">{t(errorKey(update.error))}</T> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
