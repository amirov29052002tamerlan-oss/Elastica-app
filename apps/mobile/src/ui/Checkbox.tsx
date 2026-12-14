import { spacing } from '@elastica/shared';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { T } from './Text';
import { useTheme } from './theme';

export function Checkbox({
  checked,
  onChange,
  label,
  extra,
  testID,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  extra?: ReactNode;
  testID?: string;
}) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      <Pressable
        testID={testID}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={label}
        onPress={() => onChange(!checked)}
        style={styles.press}
      >
        <View
          style={[
            styles.box,
            {
              borderColor: checked ? c.accent : c.border,
              backgroundColor: checked ? c.accent : c.surface,
            },
          ]}
        >
          {checked ? (
            <T color="accentText" bold>
              ✓
            </T>
          ) : null}
        </View>
        <T style={{ flex: 1 }}>{label}</T>
      </Pressable>
      {extra}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  press: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  box: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
