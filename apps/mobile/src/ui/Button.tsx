import { partnerColors, radius, sizes, spacing } from '@elastica/shared';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { T } from './Text';
import { useTheme } from './theme';

export interface ButtonProps {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'kaspi';
  loading?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  style?: ViewStyle;
  testID?: string;
  accessibilityHint?: string;
}

/** Large touch target (52 pt, CLAUDE.md «Дизайн и UX»: от 48 pt). */
export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  style,
  testID,
  accessibilityHint,
}: ButtonProps) {
  const c = useTheme();
  const bg = {
    primary: c.accent,
    secondary: c.surfaceMuted,
    ghost: 'transparent',
    danger: c.surfaceMuted,
    kaspi: partnerColors.kaspi,
  }[variant];
  const fg = {
    primary: 'accentText',
    secondary: 'text',
    ghost: 'accent',
    danger: 'danger',
    kaspi: 'accentText',
  }[variant] as 'accentText' | 'text' | 'accent' | 'danger';
  // Kaspi red keeps white text in both themes
  const fgColor = variant === 'kaspi' ? partnerColors.kaspiText : c[fg];
  const off = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fgColor} />
      ) : (
        <View style={styles.row}>
          {icon}
          <T
            variant="label"
            color={fg}
            bold
            center
            style={variant === 'kaspi' ? { color: fgColor } : undefined}
          >
            {title}
          </T>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: sizes.buttonHeight,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
