import { addDays, isoWeekday, zonedDate } from '@elastica/shared';

/** Monday (YYYY-MM-DD) of the week that contains `date`. */
export function weekStart(date: string): string {
  return addDays(date, 1 - isoWeekday(date));
}

/**
 * Month count and week streaks of a client's visits, in studio time.
 * A streak counts weeks (Mon-Sun) in a row with at least one visit. The current week does not
 * break it until it is over: on Monday morning yesterday's streak still stands.
 */
export function visitStreaks(visits: readonly Date[], now: Date, timeZone: string) {
  const today = zonedDate(now, timeZone);
  const month = today.slice(0, 7);
  const days = visits.map((v) => zonedDate(v, timeZone));
  const weeks = new Set(days.map(weekStart));

  let w = weekStart(today);
  if (!weeks.has(w)) w = addDays(w, -7);
  let streakWeeks = 0;
  while (weeks.has(w)) {
    streakWeeks++;
    w = addDays(w, -7);
  }

  let bestStreakWeeks = 0;
  let run = 0;
  let prev: string | null = null;
  for (const week of [...weeks].sort()) {
    run = prev !== null && addDays(prev, 7) === week ? run + 1 : 1;
    bestStreakWeeks = Math.max(bestStreakWeeks, run);
    prev = week;
  }

  return {
    month: days.filter((d) => d.slice(0, 7) === month).length,
    streakWeeks,
    bestStreakWeeks,
  };
}
