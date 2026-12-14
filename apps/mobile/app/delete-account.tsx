import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../src/data/auth';
import { useDeleteAccount } from '../src/data/queries';
import { errorKey } from '../src/lib/errors';
import { Button, Card, Screen, T } from '../src/ui';

/** Account deletion, required by App Store and Google Play. */
export default function DeleteAccountScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const staff = useAuth((s) => s.user?.roles.some((r) => r !== 'client'));
  const remove = useDeleteAccount();
  return (
    <Screen back title={t('deleteAccount.title')}>
      <Card>
        <T>{t('deleteAccount.text')}</T>
      </Card>
      {staff ? (
        <T color="warning">{t('deleteAccount.staff')}</T>
      ) : (
        <Button
          testID="delete-confirm"
          variant="danger"
          title={t('deleteAccount.confirm')}
          loading={remove.isPending}
          onPress={() => remove.mutate(undefined, { onSuccess: () => router.replace('/phone') })}
        />
      )}
      {remove.error ? <T color="danger">{t(errorKey(remove.error))}</T> : null}
      <Button variant="ghost" title={t('common.cancel')} onPress={() => router.back()} />
    </Screen>
  );
}
