import { router } from 'expo-router';
import { Linking } from 'react-native';

/** Opens a target from lib/push-route: a screen of the app, or a web page outside it. */
export function openTarget(target: string | null) {
  if (!target) return;
  if (target.startsWith('https://')) void Linking.openURL(target).catch(() => undefined);
  else router.push(target as never);
}
