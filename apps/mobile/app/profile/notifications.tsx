import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform } from 'react-native';
import { enablePush, pushPermission } from '../../src/data/push';
import { Button, Card, Screen, T } from '../../src/ui';

export default function NotificationsScreen() {
  const { t } = useTranslation();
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
    </Screen>
  );
}
