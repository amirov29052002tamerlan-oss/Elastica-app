import { Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAppConfig } from '../data/queries';
import { Button, Sheet, T } from '../ui';

export const whatsappUrl = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '')}`;

/**
 * While buying in the app is off (settings.online_sale_enabled), a membership is bought in the
 * studio: the sheet links to WhatsApp and a call. Otherwise «Купить» opens the checkout.
 */
export function BuySheet({
  visible,
  onClose,
  typeName,
}: {
  visible: boolean;
  onClose: () => void;
  typeName?: string;
}) {
  const { t } = useTranslation();
  const contacts = useAppConfig().data?.contacts;
  return (
    <Sheet visible={visible} onClose={onClose} title={t('catalog.soonTitle')}>
      {typeName ? <T variant="label">{typeName}</T> : null}
      <T color="textMuted">{t('catalog.soonText')}</T>
      {contacts?.whatsapp ? (
        <Button
          title={t('catalog.writeWhatsapp')}
          onPress={() => void Linking.openURL(whatsappUrl(contacts.whatsapp!))}
        />
      ) : null}
      {contacts?.phone ? (
        <Button
          variant="secondary"
          title={t('catalog.call')}
          onPress={() => void Linking.openURL(`tel:${contacts.phone}`)}
        />
      ) : null}
      <Button variant="ghost" title={t('common.close')} onPress={onClose} />
    </Sheet>
  );
}
