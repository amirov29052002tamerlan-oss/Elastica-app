import { visitStreaks, weekStart } from './visit-stats.js';

const TZ = 'Asia/Almaty'; // UTC+5
const at = (iso: string) => new Date(iso);

describe('weekStart', () => {
  it('returns the Monday of the week', () => {
    expect(weekStart('2026-12-14')).toBe('2026-12-14'); // Monday
    expect(weekStart('2026-12-20')).toBe('2026-12-14'); // Sunday
    expect(weekStart('2026-12-21')).toBe('2026-12-21');
  });
});

describe('visitStreaks', () => {
  const now = at('2026-12-16T12:00:00+05:00'); // Wednesday

  it('is zero without visits', () => {
    expect(visitStreaks([], now, TZ)).toEqual({ month: 0, streakWeeks: 0, bestStreakWeeks: 0 });
  });

  it('counts weeks in a row up to the current week', () => {
    const visits = [
      at('2026-12-15T19:00:00+05:00'),
      at('2026-12-09T19:00:00+05:00'),
      at('2026-12-08T19:00:00+05:00'),
      at('2026-12-01T19:00:00+05:00'),
    ];
    expect(visitStreaks(visits, now, TZ)).toMatchObject({ streakWeeks: 3, bestStreakWeeks: 3 });
  });

  it('keeps the streak while the current week has no visit yet', () => {
    const visits = [at('2026-12-09T19:00:00+05:00'), at('2026-12-02T19:00:00+05:00')];
    expect(visitStreaks(visits, now, TZ).streakWeeks).toBe(2);
  });

  it('breaks the streak after a whole week without visits', () => {
    const visits = [at('2026-12-02T19:00:00+05:00'), at('2026-11-25T19:00:00+05:00')];
    expect(visitStreaks(visits, now, TZ)).toMatchObject({ streakWeeks: 0, bestStreakWeeks: 2 });
  });

  it('uses studio time at week and month borders', () => {
    // Sunday 23:30 in Almaty is Sunday 18:30 UTC: still last week, still November
    const sundayNight = at('2026-11-29T18:30:00Z');
    const r = visitStreaks([sundayNight], at('2026-12-01T10:00:00+05:00'), TZ);
    expect(r).toMatchObject({ month: 0, streakWeeks: 1 });
    // 00:30 on 1 December in Almaty is still 30 November in UTC: counts for December
    const r2 = visitStreaks([at('2026-11-30T19:30:00Z')], at('2026-12-02T10:00:00+05:00'), TZ);
    expect(r2.month).toBe(1);
  });

  it('finds the best streak in the past', () => {
    const visits = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-12-15'].map((d) =>
      at(`${d}T10:00:00+05:00`),
    );
    expect(visitStreaks(visits, now, TZ)).toMatchObject({ streakWeeks: 1, bestStreakWeeks: 4 });
  });
});
