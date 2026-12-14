import { byPreference, type CandidateMembership, checkEligibility } from './eligibility.js';

const CT = 'ct-1';
const at = (s: string) => new Date(s);
const base: CandidateMembership = {
  id: 'm1',
  status: 'active',
  visitsTotal: 8,
  visitsLeft: 5,
  reserved: 1,
  startsAt: at('2026-12-01T00:00:00Z'),
  expiresAt: at('2026-12-31T00:00:00Z'),
  createdAt: at('2026-12-01T00:00:00Z'),
  classTypeIds: [CT],
  maxPerDay: null,
  maxPerWeek: null,
};
const session = { classTypeId: CT, startsAt: at('2026-12-15T14:00:00Z') };

describe('checkEligibility', () => {
  it('accepts a fitting membership', () => {
    expect(checkEligibility(base, session)).toBeNull();
  });
  it('rejects another class type', () => {
    expect(checkEligibility(base, { ...session, classTypeId: 'x' })).toBe('class_type');
  });
  it('rejects frozen, expired and cancelled', () => {
    for (const status of ['frozen', 'expired', 'cancelled'] as const) {
      expect(checkEligibility({ ...base, status }, session)).toBe('status');
    }
  });
  it('rejects a class outside the validity period', () => {
    expect(checkEligibility(base, { ...session, startsAt: at('2026-12-31T00:00:00Z') })).toBe(
      'dates',
    );
    expect(checkEligibility(base, { ...session, startsAt: at('2026-11-30T00:00:00Z') })).toBe(
      'dates',
    );
    expect(checkEligibility({ ...base, expiresAt: null }, session)).toBe('dates');
  });
  it('counts reserved visits as used', () => {
    expect(checkEligibility({ ...base, visitsLeft: 1, reserved: 1 }, session)).toBe('no_visits');
  });
  it('ignores the balance of an unlimited membership', () => {
    expect(
      checkEligibility({ ...base, visitsTotal: null, visitsLeft: null, reserved: 9 }, session),
    ).toBeNull();
  });
  it('accepts a not yet activated membership for any date', () => {
    expect(
      checkEligibility(
        { ...base, status: 'pending_activation', startsAt: null, expiresAt: null },
        session,
      ),
    ).toBeNull();
  });
  it('applies day and week limits', () => {
    const limited = { ...base, maxPerDay: 1, maxPerWeek: 3 };
    expect(checkEligibility(limited, session, { usedToday: 1, usedThisWeek: 1 })).toBe('day_limit');
    expect(checkEligibility(limited, session, { usedToday: 0, usedThisWeek: 3 })).toBe(
      'week_limit',
    );
    expect(checkEligibility(limited, session, { usedToday: 0, usedThisWeek: 2 })).toBeNull();
  });
});

describe('byPreference', () => {
  it('prefers active memberships that expire first, then pending ones', () => {
    const late = { ...base, id: 'late', expiresAt: at('2027-01-31T00:00:00Z') };
    const soon = { ...base, id: 'soon', expiresAt: at('2026-12-20T00:00:00Z') };
    const pending = {
      ...base,
      id: 'pending',
      status: 'pending_activation' as const,
      expiresAt: null,
    };
    expect([pending, late, soon].sort(byPreference).map((m) => m.id)).toEqual([
      'soon',
      'late',
      'pending',
    ]);
  });
  it('orders pending memberships by purchase time', () => {
    const p = { ...base, status: 'pending_activation' as const, expiresAt: null };
    const a = { ...p, id: 'a', createdAt: at('2026-12-02T00:00:00Z') };
    const b = { ...p, id: 'b', createdAt: at('2026-12-01T00:00:00Z') };
    expect([a, b].sort(byPreference).map((m) => m.id)).toEqual(['b', 'a']);
  });
});
