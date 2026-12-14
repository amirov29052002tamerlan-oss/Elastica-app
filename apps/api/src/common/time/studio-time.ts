import { addDays, isoWeekday, zonedDate, zonedTimeToUtc } from '@elastica/shared';

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Studio midnight that starts the day `days` after the studio date of `at`. */
export function studioMidnight(at: Date, days: number, timeZone: string): Date {
  return zonedTimeToUtc(addDays(zonedDate(at, timeZone), days), '00:00', timeZone);
}

/** [start, end) of the studio day containing `at`. */
export function studioDayRange(at: Date, timeZone: string): [Date, Date] {
  return [studioMidnight(at, 0, timeZone), studioMidnight(at, 1, timeZone)];
}

/** [start, end) of the studio week (Monday to Sunday) containing `at`. */
export function studioWeekRange(at: Date, timeZone: string): [Date, Date] {
  const date = zonedDate(at, timeZone);
  const monday = addDays(date, 1 - isoWeekday(date));
  return [
    zonedTimeToUtc(monday, '00:00', timeZone),
    zonedTimeToUtc(addDays(monday, 7), '00:00', timeZone),
  ];
}

/** Whole studio days between the dates of two instants (b - a). */
export function studioDaysBetween(a: Date, b: Date, timeZone: string): number {
  const da = Date.parse(`${zonedDate(a, timeZone)}T00:00:00Z`);
  const db = Date.parse(`${zonedDate(b, timeZone)}T00:00:00Z`);
  return Math.round((db - da) / DAY);
}
