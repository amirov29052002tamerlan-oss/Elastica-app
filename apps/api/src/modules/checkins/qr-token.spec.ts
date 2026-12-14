import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  distanceM,
  peekKioskBranch,
  signClientToken,
  signKioskToken,
  verifyClientToken,
  verifyKioskToken,
} from './qr-token.js';

const secret = randomBytes(32);
const at = new Date('2026-12-14T05:00:00Z');
const plus = (sec: number) => new Date(at.getTime() + sec * 1000);

describe('kiosk QR token', () => {
  const claims = { branchId: randomUUID(), deviceId: randomUUID() };
  const token = signKioskToken(claims, at, secret);

  it('round-trips branch, device and time', () => {
    const r = verifyKioskToken(token, secret, plus(10), 60);
    expect(r).toEqual({ ok: true, claims: { ...claims, issuedAt: at } });
    expect(peekKioskBranch(token)).toBe(claims.branchId);
  });

  it('is short enough for a dense-free QR code', () => {
    expect(token.length).toBeLessThan(140);
  });

  it('is accepted up to the TTL and expired after it', () => {
    expect(verifyKioskToken(token, secret, plus(60), 60).ok).toBe(true);
    expect(verifyKioskToken(token, secret, plus(61), 60)).toEqual({
      ok: false,
      code: 'QR_EXPIRED',
    });
  });

  it('allows a small clock skew but not tokens from the future', () => {
    expect(verifyKioskToken(token, secret, plus(-5), 60).ok).toBe(true);
    expect(verifyKioskToken(token, secret, plus(-6), 60)).toEqual({
      ok: false,
      code: 'QR_INVALID',
    });
  });

  it('rejects a wrong secret, a tampered body or signature, and garbage', () => {
    expect(verifyKioskToken(token, randomBytes(32), at, 60)).toEqual({
      ok: false,
      code: 'QR_INVALID',
    });
    const parts = token.split('.');
    const otherBranch = [parts[0], randomUUID().replaceAll('-', ''), ...parts.slice(2)].join('.');
    expect(verifyKioskToken(otherBranch, secret, at, 60).ok).toBe(false);
    const badSig = `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`;
    expect(verifyKioskToken(badSig, secret, at, 60).ok).toBe(false);
    for (const junk of ['', 'hello', 'EK1.a.b.c.d.e', token.replace('EK1', 'EC1')]) {
      expect(verifyKioskToken(junk, secret, at, 60)).toEqual({ ok: false, code: 'QR_INVALID' });
    }
    expect(peekKioskBranch('nope')).toBeNull();
  });

  it('gives a new token on every call (random nonce)', () => {
    expect(signKioskToken(claims, at, secret)).not.toBe(token);
  });
});

describe('client QR token', () => {
  const userId = randomUUID();
  const token = signClientToken(userId, at, secret);

  it('round-trips and expires', () => {
    expect(verifyClientToken(token, secret, plus(30), 60)).toEqual({
      ok: true,
      claims: { userId, issuedAt: at },
    });
    expect(verifyClientToken(token, secret, plus(61), 60)).toEqual({
      ok: false,
      code: 'QR_EXPIRED',
    });
  });

  it('is not accepted as a kiosk token and the other way round', () => {
    const kiosk = signKioskToken({ branchId: randomUUID(), deviceId: randomUUID() }, at, secret);
    expect(verifyClientToken(kiosk, secret, at, 60).ok).toBe(false);
    expect(verifyKioskToken(token, secret, at, 60).ok).toBe(false);
    expect(verifyClientToken(`${token}x`, secret, at, 60).ok).toBe(false);
  });
});

describe('distanceM', () => {
  it('measures metres between two points', () => {
    const studio = { lat: 43.238949, lng: 76.889709 };
    expect(distanceM(studio, studio)).toBe(0);
    // ~111 m per 0.001 degree of latitude
    const d = distanceM(studio, { lat: studio.lat + 0.001, lng: studio.lng });
    expect(d).toBeGreaterThan(105);
    expect(d).toBeLessThan(115);
  });
});
