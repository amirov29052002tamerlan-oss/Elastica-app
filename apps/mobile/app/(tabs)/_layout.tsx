import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAuth } from '../../src/data/auth';
import { useTheme } from '../../src/ui';

type Icon = keyof typeof Ionicons.glyphMap;

// Five tabs from CLAUDE.md: Home, Schedule, Scanner (center), Memberships, Profile.
export default function TabsLayout() {
  const { t } = useTranslation();
  const c = useTheme();
  const status = useAuth((s) => s.status);
  const complete = useAuth((s) => s.user?.profileComplete);
  if (status === 'signedOut') return <Redirect href="/phone" />;
  if (complete === false) return <Redirect href="/onboarding" />;

  const icon = (name: Icon) =>
    function TabIcon({ color, size }: { color: unknown; size: number }) {
      return <Ionicons name={name} color={color as string} size={size} />;
    };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textMuted,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, minHeight: 60 },
        tabBarLabelStyle: { fontFamily: 'Inter_500Medium', fontSize: 10 },
        tabBarItemStyle: { paddingHorizontal: 0 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.home'), tabBarIcon: icon('home-outline') }}
      />
      <Tabs.Screen
        name="schedule"
        options={{ title: t('tabs.schedule'), tabBarIcon: icon('calendar-outline') }}
      />
      <Tabs.Screen
        name="scanner"
        options={{
          title: t('tabs.scanner'),
          tabBarIcon: () => (
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                marginTop: -22,
                backgroundColor: c.accent,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 4,
                borderColor: c.background,
              }}
            >
              <Ionicons name="qr-code-outline" size={26} color={c.accentText} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="memberships"
        options={{ title: t('tabs.memberships'), tabBarIcon: icon('card-outline') }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: t('tabs.profile'), tabBarIcon: icon('person-outline') }}
      />
    </Tabs>
  );
}
