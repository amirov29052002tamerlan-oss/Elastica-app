import { type NextRequest, NextResponse } from 'next/server';
import {
  ACCESS_COOKIE,
  FORWARD_HEADERS,
  REFRESH_COOKIE,
  REFRESH_TTL_SEC,
  type Tokens,
  isAllowedPath,
  isStaffUser,
  refreshOnce,
  sameOrigin,
} from '@/lib/bff/tokens';

// BFF: the browser calls /api/<path>; this handler adds the staff access token from an
// httpOnly cookie and forwards to the API. Tokens never reach browser JavaScript.

export const dynamic = 'force-dynamic';

const API = () =>
  (
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    'http://localhost:3000'
  ).replace(/\/$/, '');

type Ctx = { params: Promise<{ path: string[] }> };

const error = (status: number, code: string, message: string) =>
  NextResponse.json({ code, message }, { status });

function secure(req: NextRequest) {
  return req.nextUrl.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
}

function setTokens(res: NextResponse, req: NextRequest, t: Tokens) {
  const base = { httpOnly: true, sameSite: 'strict' as const, secure: secure(req), path: '/' };
  res.cookies.set(ACCESS_COOKIE, t.accessToken, {
    ...base,
    maxAge: Math.max(60, t.accessExpiresInSec - 30),
  });
  res.cookies.set(REFRESH_COOKIE, t.refreshToken, {
    ...base,
    path: '/api',
    maxAge: REFRESH_TTL_SEC,
  });
}

function clearTokens(res: NextResponse) {
  res.cookies.set(ACCESS_COOKIE, '', { path: '/', maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, '', { path: '/api', maxAge: 0 });
}

async function forward(
  req: NextRequest,
  path: string,
  body: ArrayBuffer | undefined,
  token?: string,
) {
  const headers = new Headers();
  for (const h of FORWARD_HEADERS) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const ip = req.headers.get('x-forwarded-for');
  if (ip) headers.set('x-forwarded-for', ip);
  if (token) headers.set('authorization', `Bearer ${token}`);
  return fetch(`${API()}/${path}${req.nextUrl.search}`, {
    method: req.method,
    headers,
    body: body && body.byteLength ? body : undefined,
    cache: 'no-store',
    redirect: 'manual',
  });
}

function relay(res: Response, body: ArrayBuffer) {
  const out = new NextResponse(res.status === 204 ? null : body, { status: res.status });
  for (const h of ['content-type', 'idempotent-replayed', 'content-disposition']) {
    const v = res.headers.get(h);
    if (v) out.headers.set(h, v);
  }
  return out;
}

async function handle(req: NextRequest, ctx: Ctx) {
  const path = (await ctx.params).path.join('/');
  if (!isAllowedPath(path)) return error(404, 'NOT_FOUND', 'Not found');
  if (req.method !== 'GET' && !sameOrigin(req.headers.get('origin'), req.headers.get('host'))) {
    return error(403, 'FORBIDDEN', 'Cross-origin request');
  }
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;

  // ---- sign-in, sign-out ----
  if (path === 'auth/otp/request') {
    const res = await forward(req, path, body);
    return relay(res, await res.arrayBuffer());
  }
  if (path === 'auth/otp/verify') {
    const res = await forward(req, path, body);
    if (!res.ok) return relay(res, await res.arrayBuffer());
    const data = (await res.json()) as Tokens & { user: { roles: string[] } };
    if (!isStaffUser(data.user.roles)) {
      await fetch(`${API()}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: data.refreshToken }),
      }).catch(() => undefined);
      return error(403, 'FORBIDDEN', 'Not a staff account');
    }
    const out = NextResponse.json({ user: data.user });
    setTokens(out, req, data);
    return out;
  }
  if (path === 'auth/logout') {
    if (refreshToken) {
      await fetch(`${API()}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => undefined);
    }
    const out = new NextResponse(null, { status: 204 });
    clearTokens(out);
    return out;
  }

  // ---- everything else: with the access token, rotating it once if needed ----
  let access = req.cookies.get(ACCESS_COOKIE)?.value;
  let rotated: Tokens | null = null;
  const rotate = async () => {
    if (!refreshToken) return false;
    rotated = await refreshOnce(API(), refreshToken);
    if (rotated) access = rotated.accessToken;
    return !!rotated;
  };
  if (!access) await rotate();

  // the socket.io connection of the roster needs the token itself (15 minutes, never the refresh)
  if (path === 'bff/ws-token') {
    if (!access) return error(401, 'UNAUTHORIZED', 'Signed out');
    const out = NextResponse.json({ accessToken: access });
    if (rotated) setTokens(out, req, rotated);
    return out;
  }

  let res = await forward(req, path, body, access);
  if (res.status === 401 && !rotated && (await rotate()))
    res = await forward(req, path, body, access);
  const out = relay(res, await res.arrayBuffer());
  if (rotated) setTokens(out, req, rotated);
  else if (res.status === 401) clearTokens(out);
  return out;
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
