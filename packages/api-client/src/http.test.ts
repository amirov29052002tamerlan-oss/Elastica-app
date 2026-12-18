import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from './errors';
import { apiFetch, configureApiClient } from './http';

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('apiFetch', () => {
  it('adds base URL, bearer token and an Idempotency-Key on mutations', async () => {
    const fetch = vi.fn(async () => json(201, { id: 'b1' }));
    configureApiClient({
      baseUrl: 'https://api.test',
      getAccessToken: () => 'tok',
      fetch,
      idempotencyKey: () => 'key-12345678',
    });
    const res = await apiFetch<{ data: { id: string }; status: number }>('/bookings', {
      method: 'POST',
      body: '{}',
    });
    expect(res).toMatchObject({ data: { id: 'b1' }, status: 201 });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/bookings');
    const h = new Headers(init.headers);
    expect(h.get('Authorization')).toBe('Bearer tok');
    expect(h.get('Idempotency-Key')).toBe('key-12345678');
  });

  it('does not add an Idempotency-Key to reads; handles 204', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    configureApiClient({ baseUrl: '', fetch });
    const res = await apiFetch<{ data: unknown }>('/x');
    expect(res.data).toBeUndefined();
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(new Headers(init.headers).has('Idempotency-Key')).toBe(false);
  });

  it('refreshes once on 401 and retries with the new token, keeping the same key', async () => {
    let token = 'old';
    const fetch = vi.fn(async (_u: string | URL | Request, init?: RequestInit) =>
      new Headers(init?.headers).get('Authorization') === 'Bearer new'
        ? json(200, { ok: true })
        : json(401, { code: 'UNAUTHORIZED', message: 'x' }),
    );
    configureApiClient({
      baseUrl: '',
      fetch,
      getAccessToken: () => token,
      onUnauthorized: async () => {
        token = 'new';
        return true;
      },
    });
    const res = await apiFetch<{ data: { ok: boolean } }>('/me/bookings', { method: 'POST' });
    expect(res.data.ok).toBe(true);
    const keys = fetch.mock.calls.map((c) =>
      new Headers((c as unknown as [string, RequestInit])[1].headers).get('Idempotency-Key'),
    );
    expect(keys[0]).toBe(keys[1]);
  });

  it('never refreshes for auth endpoints (a failing refresh must not wait for itself)', async () => {
    const onUnauthorized = vi.fn(async () => true);
    configureApiClient({
      baseUrl: '',
      fetch: async () => json(401, { code: 'UNAUTHORIZED', message: 'x' }),
      onUnauthorized,
    });
    const err = await apiFetch('/auth/refresh', { method: 'POST' }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('throws ApiRequestError with the API error code', async () => {
    configureApiClient({
      baseUrl: '',
      fetch: async () => json(409, { code: 'NO_SEATS', message: 'full', details: { capacity: 1 } }),
    });
    const err = await apiFetch('/bookings', { method: 'POST' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect(err).toMatchObject({ status: 409, code: 'NO_SEATS', details: { capacity: 1 } });
  });
});
