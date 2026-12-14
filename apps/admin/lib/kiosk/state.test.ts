import { describe, expect, it } from 'vitest';
import type { KioskCheckinDto, QrTokenDto } from '@elastica/shared';
import { translate } from '../i18n';
import { FEED_SIZE, clock, mustRepair, normalizeCode, pushFeed, qrVisible } from './state';

const qr: QrTokenDto = {
  token: 'EK1.x',
  issuedAt: '2026-12-14T05:00:00.000Z',
  refreshAt: '2026-12-14T05:00:30.000Z',
  expiresAt: '2026-12-14T05:01:00.000Z',
};

const row = (id: string): KioskCheckinDto => ({
  checkinId: id,
  displayName: 'Анна К.',
  classTypeNameRu: 'Стретчинг',
  classTypeNameKk: 'Созылу',
  sessionStartsAt: '2026-12-14T05:00:00.000Z',
  method: 'qr',
  at: '2026-12-14T05:00:00.000Z',
});

describe('kiosk state', () => {
  it('hides the QR without a connection or once it expired', () => {
    const at = new Date('2026-12-14T05:00:10Z');
    expect(qrVisible(qr, true, at)).toBe(true);
    expect(qrVisible(qr, false, at)).toBe(false);
    expect(qrVisible(null, true, at)).toBe(false);
    expect(qrVisible(qr, true, new Date('2026-12-14T05:01:00Z'))).toBe(false);
  });

  it('keeps the feed newest first, without duplicates and bounded', () => {
    let feed: KioskCheckinDto[] = [];
    for (let i = 0; i < FEED_SIZE + 5; i++) feed = pushFeed(feed, row(String(i)));
    expect(feed).toHaveLength(FEED_SIZE);
    expect(feed[0]!.checkinId).toBe(String(FEED_SIZE + 4));
    feed = pushFeed(feed, row('10'));
    expect(feed.filter((r) => r.checkinId === '10')).toHaveLength(1);
    expect(feed[0]!.checkinId).toBe('10');
  });

  it('asks to pair again only for a dead token', () => {
    expect(mustRepair('KIOSK_REVOKED')).toBe(true);
    expect(mustRepair('UNAUTHORIZED')).toBe(true);
    expect(mustRepair('INTERNAL')).toBe(false);
    expect(mustRepair(undefined)).toBe(false);
  });

  it('shows the studio time and cleans a typed code', () => {
    expect(clock(new Date('2026-12-14T05:07:00Z'), 'Asia/Almaty')).toBe('10:07');
    expect(normalizeCode(' 12-34 56 7')).toBe('123456');
  });

  it('translates kiosk texts in both languages', () => {
    expect(translate('ru', 'kiosk.checkedIn', { name: 'Анна К.' })).toBe('Анна К. — отмечена ✓');
    expect(translate('kk', 'kiosk.checkedIn', { name: 'Анна К.' })).toBe('Анна К. — белгіленді ✓');
    expect(translate('ru', 'errors.PAIRING_CODE_INVALID')).toMatch(/код/);
    expect(translate('ru', 'no.such.key')).toBe('no.such.key');
  });
});
