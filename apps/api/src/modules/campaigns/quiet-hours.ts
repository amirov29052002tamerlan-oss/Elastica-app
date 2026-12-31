import { type Settings, addDays, zonedDate, zonedParts, zonedTimeToUtc } from '@elastica/shared';

type Quiet = Pick<Settings, 'quiet_hours_start' | 'quiet_hours_end' | 'timezone'>;

/** End of the quiet hours when `at` falls into them (studio time), otherwise null. */
export function quietUntil(at: Date, s: Quiet): Date | null {
  const { quiet_hours_start: start, quiet_hours_end: end, timezone } = s;
  if (start === end) return null;
  const p = zonedParts(at, timezone);
  const now = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  const today = zonedDate(at, timezone);
  if (start < end) {
    return now >= start && now < end ? zonedTimeToUtc(today, end, timezone) : null;
  }
  // over midnight: 22:00–09:00
  if (now >= start) return zonedTimeToUtc(addDays(today, 1), end, timezone);
  if (now < end) return zonedTimeToUtc(today, end, timezone);
  return null;
}
