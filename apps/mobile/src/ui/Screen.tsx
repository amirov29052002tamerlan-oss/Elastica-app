import { spacing } from '@elastica/shared';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OfflineBanner } from './OfflineBanner';
import { T } from './Text';
import { useTheme } from './theme';

/** Screen frame: safe area, title, offline banner, scroll with pull-to-refresh. */
export function Screen({
  title,
  back,
  children,
  scroll = true,
  onRefresh,
  refreshing = false,
  footer,
  right,
}: {
  title?: string;
  back?: boolean;
  children: ReactNode;
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  footer?: ReactNode;
  right?: ReactNode;
}) {
  const c = useTheme();
  const router = useRouter();
  const { t } = useTranslation();
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.root, { backgroundColor: c.background }]}
    >
      <OfflineBanner />
      {title || back ? (
        <View style={styles.header}>
          {back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.back')}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              style={styles.back}
              hitSlop={12}
            >
              <T variant="title" color="accent">
                ‹
              </T>
            </Pressable>
          ) : null}
          {title ? (
            <T
              variant={back ? 'title' : 'h1'}
              accessibilityRole="header"
              style={{ flex: 1 }}
              numberOfLines={back ? 1 : 2}
            >
              {title}
            </T>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {right}
        </View>
      ) : null}
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} />
            ) : undefined
          }
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, { flex: 1 }]}>{children}</View>
      )}
      {footer ? (
        <View style={[styles.footer, { borderTopColor: c.border, backgroundColor: c.background }]}>
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    minHeight: 52,
  },
  back: { width: 32, height: 44, justifyContent: 'center' },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  footer: { padding: spacing.md, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
});
