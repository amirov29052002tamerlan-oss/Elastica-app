import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, Switch, View } from 'react-native';
import { useAuth } from '../../src/data/auth';
import { enablePush, pushPermission } from '../../src/data/push';
import { useUpdateMe } from '../../src/data/queries';
import { errorKey } from '../../src/lib/errors';
import { Button, Card, Screen, T, useTheme } from '../../src/ui';

export default function NotificationsScreen() {
  const { t } = useTranslation();
  const c = useTheme();
  const consent = useAuth((s) => s.user?.marketingConsent === true);
  const update = useUpdateMe();
  // the switch moves at once and goes back if the server did not save it
  const marketing = update.isPending ? update.variables.marketingConsent === true : consent;
  const [status, setStatus] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  useFocusEffect(
    useCallback(() => {
      void pushPermission().then(setStatus);
    }, []),
  );
  return (
    <Screen back title={t('profile.notifications')}>
      <Card>
        <T variant="label" bold>
          {t('profile.notifyPush')}
        </T>
        <T color="textMuted">{t('profile.notifyPushHint')}</T>
        <T color={status === 'granted' ? 'success' : 'textMuted'}>
          {status === 'granted'
            ? t('profile.notifyOn')
            : status === 'denied'
              ? t('profile.notifyOff')
              : ''}
        </T>
        {status === 'undetermined' && Platform.OS !== 'web' ? (
          <Button
            title={t('profile.notifyEnable')}
            onPress={() => void enablePush(true).then(() => pushPermission().then(setStatus))}
          />
        ) : null}
        {status === 'denied' && Platform.OS !== 'web' ? (
          <Button
            variant="secondary"
            title={t('scanner.openSettings')}
            onPress={() => void Linking.openSettings()}
          />
        ) : null}
      </Card>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <T variant="label" bold style={{ flex: 1 }}>
            {t('profile.marketing')}
          </T>
          <Switch
            testID="marketing-switch"
            accessibilityLabel={t('profile.marketing')}
            value={marketing}
            disabled={update.isPending}
            trackColor={{ true: c.accent, false: c.border }}
            // the web build has its own prop for the thumb and a green default
            {...(Platform.OS === 'web' ? { activeThumbColor: c.surface } : {})}
            onValueChange={(v) => update.mutate({ marketingConsent: v })}
          />
        </View>
        <T color="textMuted">{t('profile.marketingHint')}</T>
        {update.error ? <T color="danger">{t(errorKey(update.error))}</T> : null}
      </Card>
    </Screen>
  );
}
