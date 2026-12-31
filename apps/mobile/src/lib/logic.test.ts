import { APP_LINKS } from '@elastica/shared';
import { describe, expect, it } from 'vitest';
import type { ClientOrder } from '@elastica/api-client';
import { checkinWindow, isLateCancel, nextBooking, parseKioskQr } from './booking';
import { errorCode, errorKey } from './errors';
import { keepPending, mmss, orderView, secondsLeft, shouldPoll } from './order';
import { formatPhone, parseBirthDate, phoneDigits, toE164 } from './phone';
import { pushRoute } from './push-route';
import {
  EMPTY_FILTERS,
  activeFilterCount,
  applySeats,
  daypartOf,
  sessionsForDay,
  suitsGoals,
} from './schedule';
import { isOutdated } from './version';
import { dayMonth, dayStrip, formatDate, formatTime, formatUntil } from './time';

const TZ = 'Asia/Almaty';

const session = (
  id: string,
  startsAt: string,
  extra: Partial<{ free: number; ct: string; tr: string; goals: string[] }> = {},
) => ({
  id,
  startsAt,
  free: extra.free ?? 3,
  status: 'scheduled',
  capacity: 10,
  booked: 7,
  waitlist: 0,
  classType: { id: extra.ct ?? 'stretch', goals: extra.goals ?? ['flexibility'] },
  trainer: { id: extra.tr ?? 'anna' },
});

describe('time in the studio zone', () => {
  it('formats UTC instants as Almaty wall time', () => {
    expect(formatTime('2026-12-14T14:00:00Z', TZ)).toBe('19:00');
    expect(formatDate('2026-12-31T20:00:00Z', TZ)).toBe('01.01.2027');
  });

  it('builds the 14-day strip from today in studio time', () => {
    // 21:00 UTC on Sunday is already Monday 02:00 in Almaty
    const days = dayStrip(new Date('2026-12-13T21:00:00Z'), TZ, 14, 'ru');
    expect(days).toHaveLength(14);
    expect(days[0]).toEqual({ date: '2026-12-14', weekday: 'Пн', day: 14 });
    expect(days[13]!.date).toBe('2026-12-27');
    expect(dayStrip(new Date('2026-12-14T05:00:00Z'), TZ, 1, 'kk')[0]!.weekday).toBe('Дс');
  });

  it('says dates and countdowns in both languages', () => {
    expect(dayMonth('2027-01-15', 'ru')).toBe('15 января');
    expect(dayMonth('2027-01-15', 'kk')).toBe('15 қаңтар');
    const now = new Date('2026-12-14T10:00:00Z');
    expect(formatUntil(new Date('2026-12-14T12:15:00Z'), now, 'ru')).toBe('2 ч 15 мин');
    expect(formatUntil(new Date('2026-12-14T10:00:30Z'), now, 'ru')).toBe('1 мин');
    expect(formatUntil(new Date('2026-12-16T13:00:00Z'), now, 'kk')).toBe('2 күн 3 сағ');
  });
});

describe('schedule filters', () => {
  const list = [
    session('evening', '2026-12-14T14:00:00Z', { free: 0, tr: 'dana' }), // 19:00
    session('morning', '2026-12-14T03:00:00Z', { ct: 'pilates', goals: ['posture'] }), // 08:00
    session('day', '2026-12-14T09:00:00Z'), // 14:00
    session('tomorrow', '2026-12-15T03:00:00Z'),
  ];

  it('keeps one studio day sorted by time', () => {
    expect(sessionsForDay(list, '2026-12-14', TZ, EMPTY_FILTERS, []).map((s) => s.id)).toEqual([
      'morning',
      'day',
      'evening',
    ]);
  });

  it('filters by class type, trainer, time of day, free seats and goal', () => {
    const day = (f: Partial<typeof EMPTY_FILTERS>, goals: string[] = []) =>
      sessionsForDay(list, '2026-12-14', TZ, { ...EMPTY_FILTERS, ...f }, goals).map((s) => s.id);
    expect(day({ classTypeIds: ['pilates'] })).toEqual(['morning']);
    expect(day({ trainerIds: ['dana'] })).toEqual(['evening']);
    expect(day({ dayparts: ['day', 'evening'] })).toEqual(['day', 'evening']);
    expect(day({ onlyFree: true })).toEqual(['morning', 'day']);
    expect(day({ myGoal: true }, ['posture'])).toEqual(['morning']);
    expect(activeFilterCount({ ...EMPTY_FILTERS, onlyFree: true, trainerIds: ['a', 'b'] })).toBe(3);
  });

  it('uses the API borders for the time of day', () => {
    expect(daypartOf('2026-12-14T06:59:00Z', TZ)).toBe('morning'); // 11:59
    expect(daypartOf('2026-12-14T07:00:00Z', TZ)).toBe('day'); // 12:00
    expect(daypartOf('2026-12-14T12:00:00Z', TZ)).toBe('evening'); // 17:00
  });

  it('shows «Подходит вам» only on a goal match', () => {
    expect(suitsGoals(list[0]!, ['flexibility', 'tone'])).toBe(true);
    expect(suitsGoals(list[0]!, ['tone'])).toBe(false);
    expect(suitsGoals(list[0]!, [])).toBe(false);
  });

  it('applies a live seat counter to the cached list', () => {
    const next = applySeats(list, {
      sessionId: 'day',
      free: 0,
      capacity: 10,
      booked: 10,
      waitlist: 2,
    });
    expect(next!.find((s) => s.id === 'day')).toMatchObject({ free: 0, booked: 10, waitlist: 2 });
    expect(
      applySeats(list, { sessionId: 'none', free: 0, capacity: 1, booked: 1, waitlist: 0 }),
    ).toBe(list);
  });
});

describe('booking rules on the client', () => {
  const now = new Date('2026-12-14T10:00:00Z');

  it('warns about a late cancellation inside free_cancel_hours', () => {
    expect(isLateCancel('2026-12-14T21:59:00Z', now, 12)).toBe(true);
    expect(isLateCancel('2026-12-14T22:00:00Z', now, 12)).toBe(false);
  });

  it('opens the QR button from -30 to +15 minutes around the start', () => {
    const start = '2026-12-14T10:40:00Z';
    expect(checkinWindow(start, now, 30, 15)).toEqual({
      state: 'before',
      opensAt: new Date('2026-12-14T10:10:00Z'),
    });
    expect(checkinWindow('2026-12-14T10:30:00Z', now, 30, 15).state).toBe('open');
    expect(checkinWindow('2026-12-14T09:45:00Z', now, 30, 15).state).toBe('open');
    expect(checkinWindow('2026-12-14T09:44:00Z', now, 30, 15).state).toBe('closed');
  });

  it('picks the next booking that has not ended', () => {
    const b = (id: string, start: string, end: string, status = 'booked') => ({
      id,
      status,
      session: { startsAt: start, endsAt: end },
    });
    const list = [
      b('later', '2026-12-15T10:00:00Z', '2026-12-15T11:00:00Z'),
      b('running', '2026-12-14T09:30:00Z', '2026-12-14T10:30:00Z'),
      b('over', '2026-12-14T08:00:00Z', '2026-12-14T09:00:00Z'),
      b('cancelled', '2026-12-14T11:00:00Z', '2026-12-14T12:00:00Z', 'cancelled'),
    ];
    expect(nextBooking(list, now)?.id).toBe('running');
    expect(nextBooking([], now)).toBeNull();
  });

  it('accepts only kiosk QR tokens', () => {
    const t =
      'EK1.268d7f6d42614203bfb69f3ea7f86b0c.e64b9d1a90d446cb945911ba0d41dd5b.tq1akk.HyR5AaZtncA.iLHPiuk-WFhw_-ANI6ndLHdzvJvRsSqQN-9yfE1PPyY';
    expect(parseKioskQr(` ${t}\n`)).toBe(t);
    expect(parseKioskQr(`https://evil.example/?${t}`)).toBeNull();
    expect(parseKioskQr('EC1.user.iat.nonce.sig')).toBeNull(); // a client code
    expect(parseKioskQr('EK1.a.b.c')).toBeNull();
  });
});

describe('phone and birth date input', () => {
  it('normalizes pasted numbers and formats while typing', () => {
    expect(phoneDigits('8 (777) 123-45-67')).toBe('7771234567');
    expect(phoneDigits('+7 777 123 45 67')).toBe('7771234567');
    expect(phoneDigits('777')).toBe('777');
    expect(formatPhone('777123')).toBe('+7 (777) 123');
    expect(formatPhone('7771234567')).toBe('+7 (777) 123-45-67');
    expect(toE164('7771234567')).toBe('+77771234567');
    expect(toE164('777123')).toBeNull();
  });

  it('parses DD.MM.YYYY into a real past date', () => {
    const now = new Date('2026-12-14T00:00:00Z');
    expect(parseBirthDate('29.05.2002', now)).toBe('2002-05-29');
    expect(parseBirthDate('31.02.2000', now)).toBeNull();
    expect(parseBirthDate('01.01.2030', now)).toBeNull();
    expect(parseBirthDate('2002-05-29', now)).toBeNull();
  });
});

describe('API errors', () => {
  it('maps codes to i18n keys and unknown failures to INTERNAL', () => {
    expect(errorKey({ code: 'NO_SEATS' })).toBe('errors.NO_SEATS');
    expect(errorCode(new TypeError('Network request failed'))).toBe('INTERNAL');
    expect(errorCode({ code: 'SOMETHING_NEW' })).toBe('INTERNAL');
  });
});

describe('payment order screen', () => {
  const o = (status: ClientOrder['status'], manual = false) => ({ status, manual });

  it('maps statuses to what the screen shows', () => {
    expect(orderView(o('pending'))).toBe('waiting');
    expect(orderView(o('pending', true))).toBe('manual');
    expect(orderView(o('paid'))).toBe('paid');
    expect(orderView(o('expired'))).toBe('expired');
    expect(orderView(o('failed'))).toBe('failed');
    expect(orderView(o('refunded'))).toBe('refunded');
  });

  it('polls only while the payment is open', () => {
    expect(shouldPoll(undefined)).toBe(true);
    expect(shouldPoll({ status: 'pending' })).toBe(true);
    expect(shouldPoll({ status: 'paid' })).toBe(false);
    expect(shouldPoll({ status: 'expired' })).toBe(false);
  });

  it('counts down to the order expiry', () => {
    const now = new Date('2026-12-18T10:00:00Z');
    expect(secondsLeft('2026-12-18T10:15:00Z', now)).toBe(900);
    expect(secondsLeft('2026-12-18T09:00:00Z', now)).toBe(0);
    expect(mmss(899)).toBe('14:59');
    expect(mmss(0)).toBe('00:00');
  });

  it('keeps the open order on Home until it is settled, a day at most', () => {
    const saved = { id: 'a', savedAt: 0 };
    expect(keepPending(null, undefined, 0)).toBe(false);
    expect(keepPending(saved, undefined, 1000)).toBe(true);
    expect(keepPending(saved, { id: 'a', status: 'pending' }, 1000)).toBe(true);
    expect(keepPending(saved, { id: 'a', status: 'paid' }, 1000)).toBe(false);
    expect(keepPending(saved, { id: 'a', status: 'pending' }, 25 * 3_600_000)).toBe(false);
  });

  it('a mailing or a banner leads to a screen or a web page, nothing else', () => {
    const open = (link: unknown) => pushRoute({ type: 'marketing', link });
    for (const link of APP_LINKS) expect(open(link)).toMatch(/^\//);
    expect(open('app:catalog')).toBe('/memberships?tab=catalog');
    expect(open('https://elastica.kz/a')).toBe('https://elastica.kz/a');
    for (const bad of [
      null,
      undefined,
      '',
      'app:nope',
      'http://a.kz',
      'toString',
      'javascript:alert(1)',
    ])
      expect(open(bad)).toBeNull();
  });

  it('a payment push opens its order', () => {
    expect(pushRoute({ type: 'payment_paid', orderId: 'o1', membershipId: 'm1' })).toBe(
      '/order/o1',
    );
  });
});

describe('minimum app version', () => {
  it('compares numbers, not text', () => {
    expect(isOutdated('1.9.0', '1.10.0')).toBe(true);
    expect(isOutdated('1.10.0', '1.9.0')).toBe(false);
    expect(isOutdated('1.0.0', '1.0.0')).toBe(false);
    expect(isOutdated('1.2.3', '2.0.0')).toBe(true);
  });
  it('never blocks without a limit or with an unreadable version', () => {
    expect(isOutdated('1.0.0', null)).toBe(false);
    expect(isOutdated('1.0.0', undefined)).toBe(false);
    expect(isOutdated('dev', '1.0.0')).toBe(false);
  });
});
