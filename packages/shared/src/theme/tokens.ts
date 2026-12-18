// Placeholder design tokens until the Elastica brand book arrives:
// warm light background, one accent, soft greys, dark theme from day one.
// Contrast of text/background pairs is checked in tokens.test.ts (WCAG AA >= 4.5).

export const palette = {
  light: {
    background: '#FBF7F4',
    surface: '#FFFFFF',
    surfaceMuted: '#F3ECE7',
    text: '#2B2523',
    textMuted: '#6B605B',
    border: '#E6DCD5',
    accent: '#9C4F6B',
    accentText: '#FFFFFF',
    success: '#2E7D5B',
    warning: '#8A5A00',
    danger: '#B3261E',
  },
  dark: {
    background: '#1A1615',
    surface: '#241F1D',
    surfaceMuted: '#2F2926',
    text: '#F4EEEA',
    textMuted: '#B9ADA6',
    border: '#3B3431',
    accent: '#E3A3BA',
    accentText: '#2B1520',
    success: '#7ED3A9',
    warning: '#F2C46B',
    danger: '#F2A39E',
  },
} as const;

/**
 * Partner colors that stay the same in both themes. Kaspi red for the «Оплатить в Kaspi» button
 * (CLAUDE.md, «Оплата»); the Kaspi logo waits for their partner brand book.
 */
export const partnerColors = { kaspi: '#F14635', kaspiText: '#FFFFFF' } as const;

export type ColorScheme = keyof typeof palette;
export type ColorToken = keyof (typeof palette)['light'];

export const radius = { sm: 8, md: 16, lg: 24, pill: 999 } as const;
export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const sizes = { buttonHeight: 52, minTouch: 48 } as const;

export const typography = {
  // One grotesque with full Cyrillic + Kazakh (ә ғ қ ң ө ұ ү һ і). Inter covers them.
  fontFamily: 'Inter',
  size: { caption: 13, body: 16, title: 20, h1: 28 },
  weight: { regular: '400', medium: '500', bold: '700' },
} as const;

/** WCAG relative-luminance contrast ratio between two #RRGGBB colors. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
