import { spacing } from '@elastica/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, View } from 'react-native';
import { APP_VERSION } from '../config';
import { useAppConfig } from '../data/queries';
import { isOutdated } from '../lib/version';
import { Button, Screen, T } from '../ui';

/**
 * Closes versions older than `min_app_version` (admin, «Настройки → Приложение в магазинах»)
 * with «Обновите приложение»: the only way to retire a version the API no longer supports.
 */
export function UpdateGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const config = useAppConfig().data;
  if (!isOutdated(APP_VERSION, config?.minAppVersion)) return children;
  const url = Platform.OS === 'ios' ? config?.appStoreUrl : config?.googlePlayUrl;
  return (
    <Screen scroll={false}>
      <View style={{ flex: 1, justifyContent: 'center', gap: spacing.md }}>
        <T variant="h1" center testID="update-required">
          {t('updateRequired.title')}
        </T>
        <T color="textMuted" center>
          {t('updateRequired.text')}
        </T>
        {url ? (
          <Button title={t('updateRequired.button')} onPress={() => void Linking.openURL(url)} />
        ) : null}
      </View>
    </Screen>
  );
}
