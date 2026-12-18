import { authRequest } from '@elastica/api-client';
import { spacing } from '@elastica/shared';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useAuth } from '../../src/data/auth';
import { errorKey } from '../../src/lib/errors';
import { formatPhone, phoneDigits, toE164 } from '../../src/lib/phone';
import { Button, Screen, T, TextField } from '../../src/ui';

export default function PhoneScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const [digits, setDigits] = useState('');
  const phone = toE164(digits);
  const request = useMutation({
    mutationFn: async (p: string) => (await authRequest({ phone: p })).data,
    onSuccess: (r, p) =>
      router.push({
        pathname: '/code',
        params: { phone: p, resendAfter: String(r.resendAfterSec) },
      }),
  });
  if (status === 'signedIn') return <Redirect href="/" />;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', gap: spacing.lg }}>
          <T variant="h1">{t('auth.welcome')}</T>
          <View style={{ gap: spacing.xs }}>
            <T variant="title">{t('auth.phoneTitle')}</T>
            <T color="textMuted">{t('auth.phoneHint')}</T>
          </View>
          <TextField
            testID="phone-input"
            label={t('auth.phoneLabel')}
            value={formatPhone(digits)}
            onChangeText={(v) => setDigits(phoneDigits(v.replace(/^\+7/, '')))}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            autoFocus
            error={request.error ? t(errorKey(request.error)) : null}
          />
          <Button
            testID="get-code"
            title={t('auth.getCode')}
            disabled={!phone}
            loading={request.isPending}
            onPress={() => phone && request.mutate(phone)}
          />
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
