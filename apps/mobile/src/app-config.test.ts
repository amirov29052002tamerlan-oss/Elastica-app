import { palette } from '@elastica/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import kk from '../locales/kk.json';
import ru from '../locales/ru.json';

const load = async (env: Record<string, string>) => {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return (await import('../app.config')).default;
};
afterEach(() => vi.unstubAllEnvs());

describe('app.config', () => {
  it('uses the theme colors and has every permission text in both languages', async () => {
    const c = await load({});
    expect(c.android?.adaptiveIcon?.backgroundColor).toBe(palette.light.accent);
    const splash = JSON.stringify(c.plugins);
    expect(splash).toContain(palette.light.background);
    expect(splash).toContain(palette.dark.background);
    expect(Object.keys(kk.ios)).toEqual(Object.keys(ru.ios));
  });

  it('a store build without the server address or the project fails at once', async () => {
    const eas = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' };
    await expect(load({ ...eas, EAS_PROJECT_ID: 'x' })).rejects.toThrow('EXPO_PUBLIC_API_URL');
    await expect(
      load({ ...eas, EXPO_PUBLIC_API_URL: 'https://api.example.kz', EAS_PROJECT_ID: '' }),
    ).rejects.toThrow('EAS_PROJECT_ID');
    await expect(
      load({ ...eas, EXPO_PUBLIC_API_URL: 'https://api.example.kz', EAS_PROJECT_ID: 'x' }),
    ).resolves.toMatchObject({ version: '1.0.0' });
  });
});
