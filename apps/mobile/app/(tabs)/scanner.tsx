import type { CheckinResult } from '@elastica/api-client';
import { spacing } from '@elastica/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Linking, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppConfig, useBook, useScan } from '../../src/data/queries';
import { parseKioskQr } from '../../src/lib/booking';
import { errorCode, errorDetails } from '../../src/lib/errors';
import { haptic, useLoc, useTz } from '../../src/lib/hooks';
import { formatTime } from '../../src/lib/time';
import { Button, Card, T, TextField, toast, useTheme } from '../../src/ui';

type State =
  | { kind: 'scanning' }
  | { kind: 'checking' }
  | { kind: 'success'; result: CheckinResult }
  | { kind: 'error'; error: unknown };

interface Bookable {
  sessionId: string;
  startsAt: string;
  classTypeNameRu: string;
  classTypeNameKk: string;
}

/**
 * QR check-in (CLAUDE.md, «Сканер QR»): the client scans the rotating code on the kiosk tablet.
 * The server checks everything; the app only shows the result and a next step.
 */
export default function ScannerScreen() {
  const { t } = useTranslation();
  const c = useTheme();
  const loc = useLoc();
  const tz = useTz();
  const router = useRouter();
  const config = useAppConfig().data;
  const [permission, requestPermission] = useCameraPermissions();
  const [focused, setFocused] = useState(false);
  const [state, setState] = useState<State>({ kind: 'scanning' });
  const [manual, setManual] = useState('');
  const busy = useRef(false);
  const scan = useScan();
  const book = useBook();
  const pop = useRef(new Animated.Value(0)).current;

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      setState({ kind: 'scanning' });
      busy.current = false;
      return () => setFocused(false);
    }, []),
  );

  useEffect(() => {
    if (state.kind === 'success') {
      pop.setValue(0);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 5 }).start();
    }
  }, [state, pop]);

  const submit = async (raw: string) => {
    if (busy.current) return;
    const token = parseKioskQr(raw);
    if (!token) {
      setState({ kind: 'error', error: { code: 'QR_INVALID' } });
      return;
    }
    busy.current = true;
    setState({ kind: 'checking' });
    try {
      let coords: { lat?: number; lng?: number } = {};
      if (config?.geoCheckEnabled) {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted') throw { code: 'OUT_OF_GEOFENCE', local: 'location' };
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      }
      const result = await scan.mutateAsync({ token, ...coords });
      haptic.success();
      setState({ kind: 'success', result });
    } catch (e) {
      haptic.error();
      setState({ kind: 'error', error: e });
    }
  };

  const again = () => {
    busy.current = false;
    setState({ kind: 'scanning' });
  };

  const message = (e: unknown) => {
    const code = errorCode(e);
    if ((e as { local?: string }).local === 'location') return t('scanner.locationNeeded');
    if (code === 'CHECKIN_TOO_EARLY') {
      const m = errorDetails<{ opensInMin?: number }>(e)?.opensInMin;
      if (m) return t('scanner.tooEarly', { minutes: t('common.minutes', { count: m }) });
    }
    return t(`errors.${code}`, errorDetails(e) ?? {});
  };

  // ---- result screens ----
  if (state.kind === 'success') {
    const m = state.result.membership;
    return (
      <Frame>
        <Animated.View
          style={[styles.badge, { backgroundColor: c.success, transform: [{ scale: pop }] }]}
        >
          <T variant="big" color="background">
            ✓
          </T>
        </Animated.View>
        <T variant="h1" center accessibilityLiveRegion="assertive">
          {t('scanner.successTitle')}
        </T>
        <T variant="title" center testID="scan-success">
          {m && m.visitsTotal !== null
            ? t('scanner.success', { left: m.visitsLeft, total: m.visitsTotal })
            : t('scanner.successUnlimited')}
        </T>
        <T color="textMuted" center>
          {loc(state.result.session.classTypeNameRu, state.result.session.classTypeNameKk)},{' '}
          {formatTime(state.result.session.startsAt, tz)}
        </T>
        <Button title={t('common.done')} onPress={() => router.navigate('/')} />
      </Frame>
    );
  }
  if (state.kind === 'error') {
    const bookable =
      errorCode(state.error) === 'NO_BOOKING'
        ? (errorDetails<{ bookable?: Bookable[] }>(state.error)?.bookable ?? [])
        : [];
    return (
      <Frame>
        <T
          variant="title"
          center
          color="danger"
          testID="scan-error"
          accessibilityLiveRegion="assertive"
        >
          {message(state.error)}
        </T>
        {bookable.slice(0, 2).map((b) => (
          <Button
            key={b.sessionId}
            variant="secondary"
            title={t('scanner.bookHere', {
              name: loc(b.classTypeNameRu, b.classTypeNameKk),
              time: formatTime(b.startsAt, tz),
            })}
            loading={book.isPending}
            onPress={() =>
              book.mutate(b.sessionId, {
                onSuccess: () => {
                  haptic.success();
                  toast.success(t('session.bookedToast'));
                  again();
                },
                onError: (e) => toast.error(t(`errors.${errorCode(e)}`)),
              })
            }
          />
        ))}
        <Button title={t('scanner.scanAgain')} onPress={again} />
      </Frame>
    );
  }

  // ---- camera ----
  if (Platform.OS === 'web') {
    // The web build is for development and automated checks only: paste the kiosk code.
    return (
      <Frame>
        <T variant="title" center>
          {t('scanner.title')}
        </T>
        <T color="textMuted" center>
          {t('scanner.webUnsupported')}
        </T>
        <TextField
          testID="qr-manual"
          label="QR"
          value={manual}
          onChangeText={setManual}
          autoCapitalize="none"
        />
        <Button
          testID="qr-submit"
          title={t('common.continue')}
          loading={state.kind === 'checking'}
          onPress={() => void submit(manual)}
        />
      </Frame>
    );
  }
  if (!permission) return <Frame>{null}</Frame>;
  if (!permission.granted)
    return (
      <Frame>
        <T variant="title" center>
          {t('scanner.permissionTitle')}
        </T>
        <T color="textMuted" center>
          {t('scanner.permissionText')}
        </T>
        {permission.canAskAgain ? (
          <Button title={t('scanner.allow')} onPress={() => void requestPermission()} />
        ) : (
          <Button title={t('scanner.openSettings')} onPress={() => void Linking.openSettings()} />
        )}
      </Frame>
    );

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {focused ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={state.kind === 'scanning' ? (r) => void submit(r.data) : undefined}
        />
      ) : null}
      <SafeAreaView style={styles.overlay} edges={['top']}>
        <T variant="title" center color="background" style={styles.shadow}>
          {t('scanner.title')}
        </T>
        <View style={[styles.frame, { borderColor: c.accentText }]} />
        <Card style={{ alignSelf: 'stretch' }}>
          <T center>{state.kind === 'checking' ? t('scanner.checking') : t('scanner.hint')}</T>
        </Card>
      </SafeAreaView>
    </View>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const c = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ flex: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.md }}>
        {children}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  frame: { width: 240, height: 240, borderWidth: 3, borderRadius: 24 },
  shadow: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
  badge: {
    width: 120,
    height: 120,
    borderRadius: 60,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
