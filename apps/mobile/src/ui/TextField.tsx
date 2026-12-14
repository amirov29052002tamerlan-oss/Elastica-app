import { radius, spacing } from '@elastica/shared';
import { StyleSheet, TextInput, type TextInputProps, View } from 'react-native';
import { T } from './Text';
import { fonts, useTheme } from './theme';

export function TextField({
  label,
  error,
  style,
  ...rest
}: TextInputProps & { label: string; error?: string | null }) {
  const c = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <T variant="caption" color="textMuted">
        {label}
      </T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.textMuted}
        maxFontSizeMultiplier={1.6}
        {...rest}
        style={[
          styles.input,
          { color: c.text, backgroundColor: c.surface, borderColor: error ? c.danger : c.border },
          style,
        ]}
      />
      {error ? (
        <T variant="caption" color="danger" accessibilityLiveRegion="polite">
          {error}
        </T>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 18,
    fontFamily: fonts.medium,
  },
});
