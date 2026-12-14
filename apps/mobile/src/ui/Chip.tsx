import { radius, spacing } from '@elastica/shared';
import { Pressable, StyleSheet, View } from 'react-native';
import { T } from './Text';
import { useTheme } from './theme';

/** Selectable chip (filters, goals) or a static badge when there is no onPress. */
export function Chip({
  label,
  selected,
  onPress,
  tone = 'default',
  testID,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  tone?: 'default' | 'accent' | 'success' | 'warning';
  testID?: string;
}) {
  const c = useTheme();
  const bg = selected ? c.accent : tone === 'default' ? c.surfaceMuted : c.surfaceMuted;
  const fg = selected
    ? 'accentText'
    : tone === 'accent'
      ? 'accent'
      : tone === 'success'
        ? 'success'
        : tone === 'warning'
          ? 'warning'
          : 'text';
  const body = (
    <T variant="caption" color={fg} bold>
      {label}
    </T>
  );
  if (!onPress)
    return <View style={[styles.chip, styles.badge, { backgroundColor: bg }]}>{body}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: !!selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: bg, borderColor: selected ? c.accent : c.border }]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: { minHeight: 24, paddingHorizontal: spacing.sm, borderWidth: 0, alignSelf: 'flex-start' },
});
