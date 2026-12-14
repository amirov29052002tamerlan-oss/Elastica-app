import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  ERROR_CODES,
  contrastRatio,
  formatKzt,
  isoWeekday,
  palette,
  phoneSchema,
  resolveSettings,
  resources,
  zonedDate,
  zonedTimeToUtc,
} from './index.js';

describe('settings', () => {
  it('has the defaults from CLAUDE.md', () => {
    expect(DEFAULT_SETTINGS.booking_window_days).toBe(14);
    expect(DEFAULT_SETTINGS.free_cancel_hours).toBe(12);
    expect(DEFAULT_SETTINGS.checkin_open_min).toBe(30);
    expect(DEFAULT_SETTINGS.checkin_close_min).toBe(15);
    expect(DEFAULT_SETTINGS.waitlist_confirm_minutes).toBe(30);
    expect(DEFAULT_SETTINGS.max_active_bookings).toBe(10);
    expect(DEFAULT_SETTINGS.timezone).toBe('Asia/Almaty');
  });

  it('stored rows override defaults and unknown keys are ignored', () => {
    const s = resolveSettings([
      { key: 'free_cancel_hours', value: 6 },
      { key: 'unknown', value: 1 },
    ]);
    expect(s.free_cancel_hours).toBe(6);
    expect(s.booking_window_days).toBe(14);
  });

  it('rejects a bad stored value', () => {
    expect(() => resolveSettings([{ key: 'max_active_bookings', value: 0 }])).toThrow();
  });
});

describe('time', () => {
  it('converts Almaty wall time to UTC (+05:00)', () => {
    expect(zonedTimeToUtc('2026-12-14', '19:00', 'Asia/Almaty').toISOString()).toBe(
      '2026-12-14T14:00:00.000Z',
    );
  });

  it('gives the studio-local date of a UTC instant', () => {
    expect(zonedDate(new Date('2026-12-14T20:30:00Z'), 'Asia/Almaty')).toBe('2026-12-15');
  });

  it('computes ISO weekday', () => {
    expect(isoWeekday('2026-12-14')).toBe(1);
    expect(isoWeekday('2026-12-20')).toBe(7);
  });
});

describe('money', () => {
  it('formats integer tenge and rejects fractions', () => {
    expect(formatKzt(25000).replace(/\s/g, ' ')).toBe('25 000 ₸');
    expect(() => formatKzt(10.5)).toThrow();
  });
});

describe('phone', () => {
  it('accepts +7 E.164 only', () => {
    expect(phoneSchema.safeParse('+77011234567').success).toBe(true);
    expect(phoneSchema.safeParse('87011234567').success).toBe(false);
  });
});

describe('i18n', () => {
  const flatten = (o: object, p = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === 'object' && v !== null ? flatten(v, `${p}${k}.`) : [`${p}${k}`],
    );
  const stripPlural = (k: string) => k.replace(/_(one|few|many|other)$/, '');

  it('ru and kk have the same keys (ignoring plural forms)', () => {
    const ru = new Set(flatten(resources.ru.translation).map(stripPlural));
    const kk = new Set(flatten(resources.kk.translation).map(stripPlural));
    expect([...ru].sort()).toEqual([...kk].sort());
  });

  it('every error code has a translation', () => {
    for (const code of ERROR_CODES) {
      expect(resources.ru.translation.errors).toHaveProperty(code);
      expect(resources.kk.translation.errors).toHaveProperty(code);
    }
  });
});

describe('theme', () => {
  it.each(['light', 'dark'] as const)('%s text passes WCAG AA', (scheme) => {
    const c = palette[scheme];
    expect(contrastRatio(c.text, c.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.textMuted, c.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.accentText, c.accent)).toBeGreaterThanOrEqual(4.5);
  });
});
