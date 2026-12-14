import { useTranslation } from 'react-i18next';
import { Placeholder } from '../../src/Placeholder';

export default function MembershipsScreen() {
  const { t } = useTranslation();
  return <Placeholder title={t('memberships.title')} />;
}
