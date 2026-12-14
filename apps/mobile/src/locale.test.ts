import { describe, expect, it } from 'vitest';
import { pickLocale } from './locale';

describe('pickLocale', () => {
  it('prefers the first supported device language', () => {
    expect(pickLocale(['en-US', 'kk-KZ', 'ru-RU'])).toBe('kk');
  });
  it('falls back to Russian', () => {
    expect(pickLocale(['en-US'])).toBe('ru');
  });
});
