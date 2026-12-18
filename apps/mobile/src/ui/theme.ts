import { type ColorToken, palette } from '@elastica/shared';
import { useColorScheme } from 'react-native';

export type Colors = Record<ColorToken, string>;

/** Colors from packages/shared/theme; the dark theme follows the system setting. */
export function useTheme(): Colors {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return palette[scheme];
}

/** Inter: one grotesque with full Cyrillic and Kazakh letters (ә ғ қ ң ө ұ ү һ і). */
export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;
