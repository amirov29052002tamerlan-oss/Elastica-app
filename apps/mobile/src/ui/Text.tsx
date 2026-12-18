import { typography } from '@elastica/shared';
import { Text, type TextProps } from 'react-native';
import { type Colors, fonts, useTheme } from './theme';

const VARIANTS = {
  h1: { fontSize: typography.size.h1, lineHeight: 34, fontFamily: fonts.bold },
  title: { fontSize: typography.size.title, lineHeight: 26, fontFamily: fonts.semibold },
  body: { fontSize: typography.size.body, lineHeight: 22, fontFamily: fonts.regular },
  label: { fontSize: typography.size.body, lineHeight: 22, fontFamily: fonts.medium },
  caption: { fontSize: typography.size.caption, lineHeight: 18, fontFamily: fonts.regular },
  big: { fontSize: 40, lineHeight: 46, fontFamily: fonts.bold },
} as const;

export interface TProps extends TextProps {
  variant?: keyof typeof VARIANTS;
  color?: keyof Colors;
  bold?: boolean;
  center?: boolean;
}

/** Text in the design tokens. Sizes follow the system font size (Dynamic Type / font scale). */
export function T({ variant = 'body', color = 'text', bold, center, style, ...rest }: TProps) {
  const c = useTheme();
  return (
    <Text
      maxFontSizeMultiplier={1.6}
      {...rest}
      style={[
        VARIANTS[variant],
        { color: c[color] },
        bold && { fontFamily: fonts.semibold },
        center && { textAlign: 'center' },
        style,
      ]}
    />
  );
}
