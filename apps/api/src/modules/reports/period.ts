import { addDays, isoWeekday, zonedTimeToUtc } from '@elastica/shared';

/** A report period: studio dates (both included) and the matching UTC instants [start, end). */
export interface Period {
  from: string;
  to: string;
  timezone: string;
  start: Date;
  end: Date;
}

export function toPeriod(from: string, to: string, timezone: string): Period {
  return {
    from,
    to,
    timezone,
    start: zonedTimeToUtc(from, '00:00', timezone),
    end: zonedTimeToUtc(addDays(to, 1), '00:00', timezone),
  };
}

export const spanDays = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** The period of the same length right before this one. */
export function previousPeriod(p: Period): Period {
  const days = spanDays(p.from, p.to);
  return toPeriod(addDays(p.from, -days), addDays(p.from, -1), p.timezone);
}

/** Longer periods are charted by week, so a year is ~52 bars and not 365. */
export const WEEKLY_FROM_DAYS = 63;

export const monday = (date: string) => addDays(date, 1 - isoWeekday(date));

/** Every bucket of the period, so days without data show as zero. */
export function buckets(p: Period): { step: 'day' | 'week'; dates: string[] } {
  const step = spanDays(p.from, p.to) >= WEEKLY_FROM_DAYS ? 'week' : 'day';
  const dates: string[] = [];
  for (
    let d = step === 'week' ? monday(p.from) : p.from;
    d <= p.to;
    d = addDays(d, step === 'week' ? 7 : 1)
  )
    dates.push(d);
  return { step, dates };
}
