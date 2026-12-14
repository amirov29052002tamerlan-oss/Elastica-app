import { useTranslation } from 'react-i18next';
import { Placeholder } from '../../src/Placeholder';

export default function HomeScreen() {
  const { t } = useTranslation();
  return <Placeholder title={t('tabs.home')} hint={t('home.noBookings')} />;
}
