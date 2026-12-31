import type { AltegioMembership } from './client/types.js';
import {
  activationOf,
  altegioExpiry,
  altegioPhone,
  attendanceOf,
  balanceOf,
  birthDate,
  eventMinutes,
  formatAltegioTime,
  freezeDaysOf,
  normName,
  parseAltegioTime,
  periodDays,
  periodToDays,
  setBalanceBody,
  splitName,
  visitsLeftOf,
} from './mapper.js';
import { diffMembership } from './mirror/diff.js';

const TZ = 'Asia/Almaty';

const m = (extra: Partial<AltegioMembership> = {}): AltegioMembership => ({
  id: '1',
  is_united_balance: true,
  united_balance_services_count: 5,
  balance_container: { links: [] },
  ...extra,
});

describe('Altegio mapper', () => {
  it('reads and writes Altegio local time', () => {
    expect(parseAltegioTime('2026-12-15 10:00:00', TZ).toISOString()).toBe(
      '2026-12-15T05:00:00.000Z',
    );
    expect(parseAltegioTime('2026-12-15T10:00', TZ).toISOString()).toBe('2026-12-15T05:00:00.000Z');
    expect(parseAltegioTime('2026-12-15T10:00:00+03:00', TZ).toISOString()).toBe(
      '2026-12-15T07:00:00.000Z',
    );
    expect(parseAltegioTime('2026-12-15', TZ).toISOString()).toBe('2026-12-14T19:00:00.000Z');
    expect(() => parseAltegioTime('15.12.2026', TZ)).toThrow();
    expect(formatAltegioTime(new Date('2026-12-15T05:00:00Z'), TZ)).toBe('2026-12-15 10:00:00');
  });

  it('turns the last valid moment into our expiry midnight', () => {
    const midnight = '2026-12-31T19:00:00.000Z'; // Jan 1, 00:00 Almaty
    expect(altegioExpiry('2026-12-31 23:59:59', TZ).toISOString()).toBe(midnight);
    expect(altegioExpiry('2027-01-01 00:00:00', TZ).toISOString()).toBe(midnight);
    expect(periodDays('2026-12-01 10:00:00', new Date(midnight), TZ)).toBe(31);
  });

  it('converts periods, freeze limits and activation', () => {
    expect(periodToDays(1, 3)).toBe(30);
    expect(periodToDays(2, 2)).toBe(14);
    expect(periodToDays(1, 4)).toBe(365);
    expect(periodToDays(45, 1)).toBe(45);
    expect(periodToDays(0, 1)).toBeNull();
    const type = {
      id: '1',
      title: 'x',
      allow_freeze: true,
      freeze_limit: 2,
      freeze_limit_unit_id: 2,
    };
    expect(freezeDaysOf(type)).toBe(14);
    expect(freezeDaysOf({ ...type, allow_freeze: false })).toBe(0);
    expect(activationOf({ ...type, expiration_type_id: 2 })).toBe('on_first_visit');
    expect(activationOf({ ...type, expiration_type_id: 1 })).toBe('on_purchase');
  });

  it('normalizes phones and names', () => {
    expect(altegioPhone('8 (701) 123-45-67')).toBe('+77011234567');
    expect(altegioPhone('+7 701 1234567')).toBe('+77011234567');
    expect(altegioPhone('12345')).toBeNull();
    expect(altegioPhone(null)).toBeNull();
    expect(normName('  Алёна   Ким ')).toBe('алена ким');
    expect(splitName('Анна Мария Ким')).toEqual({ firstName: 'Анна', lastName: 'Мария Ким' });
    expect(splitName('Анна', 'Ким')).toEqual({ firstName: 'Анна', lastName: 'Ким' });
    expect(splitName('', null)).toEqual({ firstName: null, lastName: null });
    expect(birthDate({ birth_day: 3, birth_month: 4, birth_year: 1995 })?.toISOString()).toBe(
      '1995-04-03T00:00:00.000Z',
    );
    expect(birthDate({ birth_day: 31, birth_month: 2, birth_year: 1995 })).toBeNull();
    expect(birthDate({ birth_day: 3, birth_month: 4 })).toBeNull();
  });

  it('reads every kind of balance', () => {
    expect(balanceOf(m())).toEqual({ kind: 'united', count: 5 });
    expect(balanceOf(m({ is_united_balance_unlimited: true }))).toEqual({ kind: 'unlimited' });
    const single = m({
      is_united_balance: false,
      balance_container: { links: [{ count: 3, service: { id: '77' } }] },
    });
    expect(balanceOf(single)).toEqual({ kind: 'single', count: 3, serviceId: '77' });
    expect(setBalanceBody(single, 2)).toEqual({
      services_balance_count: [{ service_id: 77, balance: 2 }],
    });
    expect(setBalanceBody(m(), 2)).toEqual({ united_balance_services_count: 2 });
    const split = m({
      is_united_balance: false,
      balance_container: { links: [{ count: 3 }, { count: 2 }] },
    });
    expect(balanceOf(split)).toEqual({ kind: 'split' });
    expect(visitsLeftOf(split)).toBeUndefined();
    expect(setBalanceBody(split, 1)).toBeNull();
    expect(
      balanceOf(
        m({ is_united_balance: false, balance_container: { links: [{ is_unlimited: true }] } }),
      ),
    ).toEqual({ kind: 'unlimited' });
    expect(visitsLeftOf(m({ is_united_balance_unlimited: true }))).toBeNull();
  });

  it('maps attendance and event length', () => {
    expect(attendanceOf('booked')).toBe(2);
    expect(attendanceOf('attended')).toBe(1);
    expect(attendanceOf('no_show')).toBe(-1);
    expect(attendanceOf('cancelled')).toBeNull();
    expect(eventMinutes(3300)).toBe(55);
    expect(eventMinutes(55)).toBe(55);
    expect(eventMinutes(0)).toBe(55);
  });

  it('finds differences of a linked membership', () => {
    const ours = { status: 'active', visitsLeft: 5, expiresAt: new Date('2026-12-31T19:00:00Z') };
    const theirs = m({ expiration_date: '2026-12-31 23:59:59' });
    expect(diffMembership(ours, theirs, TZ)).toEqual([]);
    expect(diffMembership({ ...ours, visitsLeft: 4 }, theirs, TZ)).toEqual([
      { field: 'balance', ours: '4', theirs: '5' },
    ]);
    expect(diffMembership({ ...ours, status: 'frozen' }, theirs, TZ)[0]?.field).toBe('frozen');
    expect(diffMembership(ours, { ...theirs, expiration_date: '2027-01-05 23:59:59' }, TZ)).toEqual(
      [{ field: 'expires', ours: '2026-12-31', theirs: '2027-01-05' }],
    );
    // a refunded membership must show nothing left in Altegio
    expect(diffMembership({ ...ours, status: 'cancelled' }, theirs, TZ)).toEqual([
      { field: 'balance', ours: '0', theirs: '5' },
    ]);
  });
});
