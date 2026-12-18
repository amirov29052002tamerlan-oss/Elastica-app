import { notificationsRegisterToken } from '@elastica/api-client';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import { pushRoute } from '../lib/push-route';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function pushPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  if (Platform.OS === 'web') return 'denied';
  return (await Notifications.getPermissionsAsync()).status;
}

/**
 * Asks for permission (after the first booking, not on first launch) and sends the Expo
 * push token to the API. Needs the EAS project id (app.config extra.eas.projectId).
 */
export async function enablePush(ask: boolean): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Elastica',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)
    ?.eas?.projectId;
  if (!projectId) {
    console.warn('push: EAS projectId is not set, token not registered');
    return false;
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await notificationsRegisterToken({ token, platform: Platform.OS === 'ios' ? 'ios' : 'android' });
  return true;
}

/** Opens the right screen when a notification is tapped. Returns an unsubscribe function. */
export function listenToNotificationTaps(): () => void {
  if (Platform.OS === 'web') return () => undefined;
  const open = (r: Notifications.NotificationResponse | null) => {
    const route = pushRoute(r?.notification.request.content.data);
    if (route) router.push(route as never);
  };
  void Notifications.getLastNotificationResponseAsync().then(open);
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}
