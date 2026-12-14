import { describe, expect, it } from 'vitest';
import { themeCss } from './theme-css';

describe('themeCss', () => {
  it('emits light and dark variables from shared tokens', () => {
    const css = themeCss();
    expect(css).toContain('--color-background: #FBF7F4');
    expect(css).toContain('--color-accent-text:');
    expect(css).toContain('prefers-color-scheme: dark');
  });
});
