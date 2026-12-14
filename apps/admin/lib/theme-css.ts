import { palette, type ColorScheme } from '@elastica/shared';

/** CSS variables generated from packages/shared design tokens (single source of colors). */
export function themeCss(): string {
  const vars = (scheme: ColorScheme) =>
    Object.entries(palette[scheme])
      .map(([k, v]) => `--color-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${v};`)
      .join(' ');
  return `:root { ${vars('light')} } @media (prefers-color-scheme: dark) { :root { ${vars('dark')} } }`;
}
