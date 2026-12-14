import type { KioskCheckinDto, QrTokenDto } from '@elastica/shared';

/** localStorage key of the device token (the tablet's only secret). */
export const KIOSK_TOKEN_KEY = 'elastica.kiosk.token';
/** How long «Анна К. — отмечена ✓» stays on screen. */
export const TOAST_MS = 3000;
export const FEED_SIZE = 20;

/** Errors after which the stored token is useless and the tablet must be paired again. */
export function mustRepair(code: string | undefined): boolean {
  return code === 'UNAUTHORIZED' || code === 'KIOSK_REVOKED';
}

/**
 * Show the QR only while connected and before it expires: a code frozen on screen by a lost
 * connection would be refused anyway and only confuse clients.
 */
export function qrVisible(qr: QrTokenDto | null, connected: boolean, now: Date): boolean {
  return !!qr && connected && now.getTime() < Date.parse(qr.expiresAt);
}

/** Newest first, no duplicates (a reconnect may resend), at most FEED_SIZE rows. */
export function pushFeed(feed: KioskCheckinDto[], row: KioskCheckinDto): KioskCheckinDto[] {
  return [row, ...feed.filter((r) => r.checkinId !== row.checkinId)].slice(0, FEED_SIZE);
}

/** HH:MM in the studio time zone. */
export function clock(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}

/** A string that is a 6-digit pairing code, from whatever was typed. */
export function normalizeCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, 6);
}
