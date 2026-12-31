import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useUnreadCount } from '../data/queries';
import { T, useTheme } from '../ui';

/** Opens the inbox; shows how many messages are unread. */
export function Bell() {
  const { t } = useTranslation();
  const c = useTheme();
  const router = useRouter();
  const count = useUnreadCount().data ?? 0;
  return (
    <Pressable
      testID="home-inbox"
      accessibilityRole="button"
      accessibilityLabel={
        count ? `${t('home.inbox')}. ${t('inbox.unreadCount', { count })}` : t('home.inbox')
      }
      onPress={() => router.push('/notifications')}
      style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name="notifications-outline" size={26} color={c.text} />
      {count ? (
        <View
          style={{
            position: 'absolute',
            top: 4,
            right: 2,
            minWidth: 20,
            height: 20,
            borderRadius: 10,
            paddingHorizontal: 5,
            backgroundColor: c.accent,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <T
            color="accentText"
            bold
            maxFontSizeMultiplier={1}
            style={{ fontSize: 12, lineHeight: 16 }}
          >
            {count > 99 ? '99+' : count}
          </T>
        </View>
      ) : null}
    </Pressable>
  );
}
