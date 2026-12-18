import NetInfo from '@react-native-community/netinfo';
import { spacing } from '@elastica/shared';
import { onlineManager } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { T } from './Text';
import { useTheme } from './theme';

/** Wires TanStack Query to the network state (paused queries resume when back online). */
export function setupOnlineManager() {
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((s) => setOnline(s.isConnected !== false)),
  );
}

/** «Нет соединения»: the cached schedule and memberships stay on screen. */
export function OfflineBanner() {
  const { t } = useTranslation();
  const c = useTheme();
  const [online, setOnline] = useState(onlineManager.isOnline());
  useEffect(() => onlineManager.subscribe(setOnline), []);
  if (online) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: c.surfaceMuted,
        padding: spacing.sm,
        paddingHorizontal: spacing.md,
      }}
    >
      <T variant="caption" color="warning" center>
        {t('common.offline')}
      </T>
    </View>
  );
}
