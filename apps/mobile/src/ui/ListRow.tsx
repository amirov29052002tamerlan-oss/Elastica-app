import { spacing } from '@elastica/shared';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { T } from './Text';
import { useTheme } from './theme';

export function ListRow({
  title,
  value,
  hint,
  onPress,
  danger,
  right,
  testID,
}: {
  title: string;
  value?: string;
  /** Second line under the title. */
  hint?: string;
  onPress?: () => void;
  danger?: boolean;
  right?: ReactNode;
  testID?: string;
}) {
  const c = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: c.border },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={{ flex: 1, paddingVertical: spacing.sm }}>
        <T color={danger ? 'danger' : 'text'}>{title}</T>
        {hint ? (
          <T variant="caption" color="textMuted">
            {hint}
          </T>
        ) : null}
      </View>
      {value ? (
        <T color="textMuted" numberOfLines={1} style={{ flexShrink: 1, maxWidth: '50%' }}>
          {value}
        </T>
      ) : null}
      {right}
      {onPress && !right ? <T color="textMuted">›</T> : null}
    </Pressable>
  );
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      {title ? (
        <T
          variant="caption"
          color="textMuted"
          accessibilityRole="header"
          style={{ paddingHorizontal: spacing.xs }}
        >
          {title.toUpperCase()}
        </T>
      ) : null}
      <View style={[styles.section, { backgroundColor: c.surface, borderColor: c.border }]}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  section: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
});
