import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Rotating QR tokens (CLAUDE.md, «QR-отметка посещения»).
//
// Kiosk token, shown on the tablet and scanned by the client:
//   EK1.<branch>.<device>.<iat>.<nonce>.<sig>
// Client token, shown in the app and scanned by the kiosk camera (mode client_qr):
//   EC1.<user>.<iat>.<nonce>.<sig>
// Ids are UUIDs without dashes, iat is Unix seconds in base 36, nonce is 8 random bytes and
// sig is HMAC-SHA256 over everything before it, all base64url. The kiosk secret is the branch's
// own (branches.qr_secret_enc); the client secret is derived on the server. Tokens are not
// single-use: one kiosk code is scanned by the whole group, the booking check does the rest.

export const KIOSK_PREFIX = 'EK1';
export const CLIENT_PREFIX = 'EC1';
/** Accepted clock difference between the tablet/app and the server. */
export const CLOCK_SKEW_SEC = 5;

export type QrFailure = 'QR_INVALID' | 'QR_EXPIRED';

export interface KioskClaims {
  branchId: string;
  deviceId: string;
  issuedAt: Date;
}

export interface ClientClaims {
  userId: string;
  issuedAt: Date;
}

const UUID_HEX = /^[0-9a-f]{32}$/;

const compact = (uuid: string) => uuid.replaceAll('-', '').toLowerCase();

function expand(hex: string): string | null {
  if (!UUID_HEX.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sign(secret: Buffer, body: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

function signatureOk(secret: Buffer, body: string, sig: string): boolean {
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function makeToken(prefix: string, parts: string[], issuedAt: Date, secret: Buffer) {
  const iat = Math.floor(issuedAt.getTime() / 1000).toString(36);
  const nonce = randomBytes(8).toString('base64url');
  const body = [prefix, ...parts, iat, nonce].join('.');
  return `${body}.${sign(secret, body)}`;
}

function parseIat(s: string): Date | null {
  if (!/^[0-9a-z]{1,10}$/.test(s)) return null;
  const sec = parseInt(s, 36);
  return Number.isFinite(sec) ? new Date(sec * 1000) : null;
}

/** Age check after the signature is known to be good. */
function checkAge(issuedAt: Date, now: Date, ttlSec: number): QrFailure | null {
  const age = (now.getTime() - issuedAt.getTime()) / 1000;
  if (age < -CLOCK_SKEW_SEC) return 'QR_INVALID';
  if (age > ttlSec) return 'QR_EXPIRED';
  return null;
}

export function signKioskToken(
  claims: { branchId: string; deviceId: string },
  issuedAt: Date,
  secret: Buffer,
): string {
  return makeToken(
    KIOSK_PREFIX,
    [compact(claims.branchId), compact(claims.deviceId)],
    issuedAt,
    secret,
  );
}

/** Reads the branch id of a kiosk token before its signature is checked (to find the secret). */
export function peekKioskBranch(token: string): string | null {
  const p = token.trim().split('.');
  if (p.length !== 6 || p[0] !== KIOSK_PREFIX) return null;
  return expand(p[1]!);
}

export function verifyKioskToken(
  token: string,
  secret: Buffer,
  now: Date,
  ttlSec: number,
): { ok: true; claims: KioskClaims } | { ok: false; code: QrFailure } {
  const p = token.trim().split('.');
  if (p.length !== 6 || p[0] !== KIOSK_PREFIX) return { ok: false, code: 'QR_INVALID' };
  const [, b, d, iat, , sig] = p as [string, string, string, string, string, string];
  const branchId = expand(b);
  const deviceId = expand(d);
  const issuedAt = parseIat(iat);
  if (!branchId || !deviceId || !issuedAt) return { ok: false, code: 'QR_INVALID' };
  if (!signatureOk(secret, p.slice(0, 5).join('.'), sig)) return { ok: false, code: 'QR_INVALID' };
  const age = checkAge(issuedAt, now, ttlSec);
  if (age) return { ok: false, code: age };
  return { ok: true, claims: { branchId, deviceId, issuedAt } };
}

export function signClientToken(userId: string, issuedAt: Date, secret: Buffer): string {
  return makeToken(CLIENT_PREFIX, [compact(userId)], issuedAt, secret);
}

export function verifyClientToken(
  token: string,
  secret: Buffer,
  now: Date,
  ttlSec: number,
): { ok: true; claims: ClientClaims } | { ok: false; code: QrFailure } {
  const p = token.trim().split('.');
  if (p.length !== 5 || p[0] !== CLIENT_PREFIX) return { ok: false, code: 'QR_INVALID' };
  const [, u, iat, , sig] = p as [string, string, string, string, string];
  const userId = expand(u);
  const issuedAt = parseIat(iat);
  if (!userId || !issuedAt) return { ok: false, code: 'QR_INVALID' };
  if (!signatureOk(secret, p.slice(0, 4).join('.'), sig)) return { ok: false, code: 'QR_INVALID' };
  const age = checkAge(issuedAt, now, ttlSec);
  if (age) return { ok: false, code: age };
  return { ok: true, claims: { userId, issuedAt } };
}

/** Great-circle distance in metres (haversine), for the optional location check. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
