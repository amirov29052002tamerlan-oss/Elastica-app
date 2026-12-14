import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../src/theme';

// Five tabs from CLAUDE.md: Home, Schedule, Scanner (center), Memberships, Profile.
export default function TabsLayout() {
  const { t } = useTranslation();
  const c = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textMuted,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.home') }} />
      <Tabs.Screen name="schedule" options={{ title: t('tabs.schedule') }} />
      <Tabs.Screen name="scanner" options={{ title: t('tabs.scanner') }} />
      <Tabs.Screen name="memberships" options={{ title: t('tabs.memberships') }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile') }} />
    </Tabs>
  );
}
