import { radius, spacing } from '@elastica/shared';
import { Pressable, StyleSheet, View } from 'react-native';
import { T } from './Text';
import { useTheme } from './theme';

export function Segmented<K extends string>({
  items,
  value,
  onChange,
}: {
  items: Array<{ key: K; label: string }>;
  value: K;
  onChange: (k: K) => void;
}) {
  const c = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.root, { backgroundColor: c.surfaceMuted }]}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable
            key={it.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(it.key)}
            style={[styles.item, on && { backgroundColor: c.surface }]}
          >
            <T variant="caption" bold={on} color={on ? 'text' : 'textMuted'} center>
              {it.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', borderRadius: radius.md, padding: 4, gap: 4 },
  item: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
});
