import { useTranslation } from 'react-i18next';
import { Placeholder } from '../../src/Placeholder';

export default function ScannerScreen() {
  const { t } = useTranslation();
  return <Placeholder title={t('tabs.scanner')} hint={t('scanner.hint')} />;
}
