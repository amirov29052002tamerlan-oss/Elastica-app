import { radius, spacing, typography } from '@elastica/shared';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from './theme';

/** Stage 0 screen stub. Real screens arrive in stage 3. */
export function Placeholder({ title, hint }: { title: string; hint?: string }) {
  const c = useTheme();
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]}>
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>
          {title}
        </Text>
        {hint ? <Text style={[styles.hint, { color: c.textMuted }]}>{hint}</Text> : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: spacing.md },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.sm },
  title: { fontSize: typography.size.h1, fontWeight: typography.weight.bold },
  hint: { fontSize: typography.size.body },
});
