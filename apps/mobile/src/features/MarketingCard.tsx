import { spacing } from '@elastica/shared';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAuth } from '../data/auth';
import { useUpdateMe } from '../data/queries';
import { errorKey } from '../lib/errors';
import { Button, Card, T } from '../ui';

/** Asked once, of those who have never answered; either answer hides it for good. */
export function MarketingCard() {
  const { t } = useTranslation();
  const consent = useAuth((s) => s.user?.marketingConsent);
  const update = useUpdateMe();
  if (consent !== null) return null;
  const answer = (marketingConsent: boolean) => update.mutate({ marketingConsent });
  return (
    <Card testID="marketing-card">
      <T variant="label" bold>
        {t('home.marketingTitle')}
      </T>
      <T color="textMuted">{t('home.marketingBody')}</T>
      <View style={{ gap: spacing.sm }}>
        <Button
          testID="marketing-yes"
          variant="secondary"
          title={t('home.marketingYes')}
          disabled={update.isPending}
          onPress={() => answer(true)}
        />
        <Button
          testID="marketing-no"
          variant="ghost"
          title={t('home.marketingNo')}
          disabled={update.isPending}
          onPress={() => answer(false)}
        />
      </View>
      {update.error ? <T color="danger">{t(errorKey(update.error))}</T> : null}
    </Card>
  );
}
