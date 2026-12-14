import { useTranslation } from 'react-i18next';
import { Placeholder } from '../../src/Placeholder';

export default function ScheduleScreen() {
  const { t } = useTranslation();
  return <Placeholder title={t('schedule.title')} />;
}
