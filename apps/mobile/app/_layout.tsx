import '../src/i18n';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { APP_VERSION } from '../src/config';
import { setupApi } from '../src/data/api';
import { auth, useAuth } from '../src/data/auth';
import { hydratePendingOrder } from '../src/data/pending-order';
import { listenToNotificationTaps } from '../src/data/push';
import { AsyncStorage } from '../src/data/storage';
import { UpdateGate } from '../src/features/UpdateGate';
import { setLocale } from '../src/i18n';
import { initSentry } from '../src/sentry';
import { ToastHost, setupOnlineManager, useTheme } from '../src/ui';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
initSentry();
setupApi();
setupOnlineManager();

const DAY = 24 * 3_600_000;
/** Cached between launches so the schedule and memberships show without a network. */
const PERSISTED = new Set([
  'sessions',
  'me',
  'app-config',
  'class-types',
  'trainers',
  'goals',
  'membership-types',
  'banners',
]);

export default function RootLayout() {
  const c = useTheme();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { gcTime: DAY, staleTime: 30_000, retry: 1, networkMode: 'offlineFirst' },
        },
      }),
  );
  const [persister] = useState(() => createAsyncStoragePersister({ storage: AsyncStorage }));
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const status = useAuth((s) => s.status);
  const locale = useAuth((s) => s.user?.locale);

  useEffect(() => {
    void auth.hydrate();
    void hydratePendingOrder();
    return listenToNotificationTaps();
  }, []);
  useEffect(() => {
    if (locale) setLocale(locale);
  }, [locale]);

  const ready = (fontsLoaded || !!fontError) && status !== 'loading';
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  if (!ready) return null;

  return (
    <PersistQueryClientProvider
      client={queryClient}
      // show the saved copy at once, then refresh everything from the server
      onSuccess={() => void queryClient.invalidateQueries()}
      persistOptions={{
        persister,
        maxAge: DAY,
        buster: APP_VERSION,
        dehydrateOptions: {
          shouldDehydrateQuery: (q) =>
            q.state.status === 'success' && PERSISTED.has(String(q.queryKey[0])),
        },
      }}
    >
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <UpdateGate>
          <Stack
            screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background } }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="session/[id]" options={{ presentation: 'card' }} />
          </Stack>
        </UpdateGate>
        <ToastHost />
      </SafeAreaProvider>
    </PersistQueryClientProvider>
  );
}
