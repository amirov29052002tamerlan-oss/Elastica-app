// Server-only: tokens of a staff session live in httpOnly cookies, never in browser JavaScript.
// The Next.js server (BFF) adds the bearer token to API calls and rotates it when it expires.

export const ACCESS_COOKIE = 'el_at';
export const REFRESH_COOKIE = 'el_rt';
export const REFRESH_TTL_SEC = 30 * 24 * 3600;

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  accessExpiresInSec: number;
}

type Fetch = typeof fetch;

const inflight = new Map<string, { at: number; promise: Promise<Tokens | null> }>();
/** A rotated pair stays reusable briefly: parallel requests with the old cookie get the same pair. */
const REUSE_MS = 30_000;

/**
 * Rotates a refresh token once, however many requests ask at the same time. The API revokes
 * the whole token family when a refresh token is presented twice, so parallel refreshes with
 * one token would sign the person out.
 */
export function refreshOnce(apiBase: string, refreshToken: string, doFetch: Fetch = fetch) {
  const now = Date.now();
  for (const [k, v] of inflight) if (now - v.at > REUSE_MS) inflight.delete(k);
  const hit = inflight.get(refreshToken);
  if (hit) return hit.promise;
  const promise = (async () => {
    const res = await doFetch(`${apiBase}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Tokens;
    return {
      accessToken: body.accessToken,
      refreshToken: body.refreshToken,
      accessExpiresInSec: body.accessExpiresInSec,
    };
  })().catch(() => null);
  inflight.set(refreshToken, { at: now, promise });
  return promise;
}

/** Staff roles that may sign in to the admin. */
export const STAFF_ROLES = ['trainer', 'admin', 'owner'] as const;
export const isStaffUser = (roles: readonly string[]) =>
  roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r));

/** Request headers passed through to the API. */
export const FORWARD_HEADERS = [
  'content-type',
  'idempotency-key',
  'accept-language',
  // the visitor's address set by Caddy: the API limits sign-in codes per address
  'x-forwarded-for',
] as const;

/** Same-origin check for state-changing requests (cookies are SameSite=Strict as well). */
export function sameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin) return true; // same-origin fetch of GET/HEAD; browsers send Origin on POST
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Only these API paths can be called through the BFF. */
export function isAllowedPath(path: string): boolean {
  if (path.includes('..')) return false;
  if (path === 'auth/refresh') return false; // handled inside the BFF only
  if (path.startsWith('kiosk/')) return false; // the kiosk calls the API directly
  return /^[A-Za-z0-9/_-]+$/.test(path);
}
