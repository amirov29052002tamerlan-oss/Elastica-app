import { authRequest, authVerify } from '@elastica/api-client';
import { spacing } from '@elastica/shared';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { auth } from '../../src/data/auth';
import { errorKey } from '../../src/lib/errors';
import { haptic } from '../../src/lib/hooks';
import { formatPhone } from '../../src/lib/phone';
import { Button, Screen, T, TextField } from '../../src/ui';

export default function CodeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ phone: string; resendAfter?: string }>();
  const phone = params.phone ?? '';
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(Number(params.resendAfter ?? 60));

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const verify = useMutation({
    mutationFn: async (c: string) => (await authVerify({ phone, code: c })).data,
    onSuccess: async (tokens) => {
      await auth.signIn(tokens);
      router.replace(tokens.user.profileComplete ? '/' : '/onboarding');
    },
    onError: () => {
      haptic.error();
      setCode('');
    },
  });
  const resend = useMutation({
    mutationFn: async () => (await authRequest({ phone })).data,
    onSuccess: (r) => setWait(r.resendAfterSec),
  });

  const onChange = (v: string) => {
    const digits = v.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && !verify.isPending) verify.mutate(digits);
  };
  const error = verify.error ?? resend.error;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Screen back scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', gap: spacing.lg }}>
          <View style={{ gap: spacing.xs }}>
            <T variant="h1">{t('auth.codeTitle')}</T>
            <T color="textMuted">{t('auth.codeSent', { phone: formatPhone(phone.slice(2)) })}</T>
          </View>
          <TextField
            testID="code-input"
            label={t('auth.codeLabel')}
            value={code}
            onChangeText={onChange}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            maxLength={6}
            autoFocus
            style={{ letterSpacing: 8, fontSize: 24 }}
            error={error ? t(errorKey(error)) : null}
          />
          <Button
            testID="sign-in"
            title={t('auth.signIn')}
            disabled={code.length !== 6}
            loading={verify.isPending}
            onPress={() => verify.mutate(code)}
          />
          {wait > 0 ? (
            <T color="textMuted" center>
              {t('auth.resendIn', { sec: wait })}
            </T>
          ) : (
            <Button
              variant="ghost"
              title={t('auth.resend')}
              loading={resend.isPending}
              onPress={() => resend.mutate()}
            />
          )}
          <Button variant="ghost" title={t('auth.changePhone')} onPress={() => router.back()} />
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
