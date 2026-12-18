import { describe, expect, it, vi } from 'vitest';
import { isAllowedPath, isStaffUser, refreshOnce, sameOrigin } from './tokens';

const tokens = (n: number) => ({
  accessToken: `a${n}`,
  refreshToken: `r${n}`,
  accessExpiresInSec: 900,
});

describe('refreshOnce', () => {
  it('rotates a refresh token once for parallel callers', async () => {
    let n = 0;
    const fetch = vi.fn(async () => new Response(JSON.stringify(tokens(++n)), { status: 200 }));
    const results = await Promise.all(
      Array.from({ length: 5 }, () => refreshOnce('http://api', 'rt-parallel', fetch)),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(new Set(results.map((r) => r?.accessToken))).toEqual(new Set(['a1']));
    // a late request with the old cookie still gets the rotated pair
    expect((await refreshOnce('http://api', 'rt-parallel', fetch))?.refreshToken).toBe('r1');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('returns null when the API refuses or is down', async () => {
    const refused = vi.fn(async () => new Response('{}', { status: 401 }));
    expect(await refreshOnce('http://api', 'rt-bad', refused)).toBeNull();
    const down = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    expect(await refreshOnce('http://api', 'rt-down', down)).toBeNull();
  });
});

describe('guards', () => {
  it('lets only staff into the admin', () => {
    expect(isStaffUser(['client'])).toBe(false);
    expect(isStaffUser(['client', 'trainer'])).toBe(true);
    expect(isStaffUser(['owner'])).toBe(true);
  });

  it('checks the origin of mutations', () => {
    expect(sameOrigin('https://admin.elastica.kz', 'admin.elastica.kz')).toBe(true);
    expect(sameOrigin('https://evil.example', 'admin.elastica.kz')).toBe(false);
    expect(sameOrigin('not a url', 'admin.elastica.kz')).toBe(false);
    expect(sameOrigin(null, 'admin.elastica.kz')).toBe(true);
  });

  it('proxies only plain API paths', () => {
    expect(isAllowedPath('admin/clients')).toBe(true);
    expect(isAllowedPath('admin/clients/4b6c0f8e-1c1a-4a3e-9d3a-1a2b3c4d5e6f/notes')).toBe(true);
    expect(isAllowedPath('auth/refresh')).toBe(false);
    expect(isAllowedPath('kiosk/qr')).toBe(false);
    expect(isAllowedPath('../secret')).toBe(false);
    expect(isAllowedPath('admin/clients?x=1')).toBe(false);
  });
});
