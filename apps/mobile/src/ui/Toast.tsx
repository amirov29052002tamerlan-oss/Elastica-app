import { radius, spacing } from '@elastica/shared';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { T } from './Text';
import { useTheme } from './theme';

interface ToastState {
  text: string | null;
  tone: 'success' | 'error';
  seq: number;
}

const useToast = create<ToastState>(() => ({ text: null, tone: 'success', seq: 0 }));

export const toast = {
  success: (text: string) => useToast.setState((s) => ({ text, tone: 'success', seq: s.seq + 1 })),
  error: (text: string) => useToast.setState((s) => ({ text, tone: 'error', seq: s.seq + 1 })),
};

/** One short message at a time, read out by screen readers. */
export function ToastHost() {
  const { text, tone, seq } = useToast();
  const c = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!text) return;
    const id = setTimeout(() => useToast.setState({ text: null }), 3500);
    return () => clearTimeout(id);
  }, [seq, text]);
  if (!text) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        { top: insets.top + spacing.sm, backgroundColor: tone === 'success' ? c.text : c.danger },
      ]}
    >
      <T color="background" center testID="toast">
        {text}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    zIndex: 100,
  },
});
