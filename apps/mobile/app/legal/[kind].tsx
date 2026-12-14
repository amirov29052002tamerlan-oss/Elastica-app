import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { type LegalKind, useLegal } from '../../src/data/queries';
import { useLoc } from '../../src/lib/hooks';
import { Screen, SkeletonCard, T } from '../../src/ui';

const TITLES: Record<LegalKind, string> = {
  pd_consent: 'onboarding.consentPd',
  studio_rules: 'profile.rules',
  privacy: 'profile.privacy',
  offer: 'profile.offer',
};

/** Legal texts from the admin (CLAUDE.md, «Юридическое»), in the client's language. */
export default function LegalScreen() {
  const { t } = useTranslation();
  const loc = useLoc();
  const { kind } = useLocalSearchParams<{ kind: LegalKind }>();
  const doc = useLegal(kind);
  return (
    <Screen back title={t(TITLES[kind] ?? 'profile.rules')}>
      {doc.data ? (
        <T selectable>{loc(doc.data.bodyRu, doc.data.bodyKk)}</T>
      ) : doc.isError ? (
        <T color="danger">{t('common.error')}</T>
      ) : (
        <SkeletonCard lines={8} />
      )}
    </Screen>
  );
}
