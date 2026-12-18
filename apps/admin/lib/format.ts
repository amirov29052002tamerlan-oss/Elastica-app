import { addDays, isoWeekday, zonedDate, zonedParts, zonedTimeToUtc } from '@elastica/shared';

// Dates and times are shown in the branch's time zone (studio time), whatever the
// time zone of the computer at the front desk.

const intl = (locale: string) => (locale === 'kk' ? 'kk-KZ' : 'ru-RU');

export function fmtTime(iso: string | Date, tz: string) {
  const p = zonedParts(new Date(iso), tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export function fmtDate(iso: string | Date, tz: string, locale = 'ru') {
  return new Intl.DateTimeFormat(intl(locale), {
    timeZone: tz,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso));
}

export function fmtDateTime(iso: string | Date, tz: string, locale = 'ru') {
  return `${fmtDate(iso, tz, locale)} ${fmtTime(iso, tz)}`;
}

/** "пн, 15 дек." */
export function fmtDay(date: string, locale = 'ru') {
  return new Intl.DateTimeFormat(intl(locale), {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(`${date}T12:00:00Z`));
}

export function fmtMoney(kzt: number) {
  return `${new Intl.NumberFormat('ru-RU').format(kzt)} ₸`;
}

/** +77071234567 → +7 707 123 45 67 */
export function fmtPhone(phone: string | null) {
  if (!phone) return '—';
  const m = /^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  return m ? `+7 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : phone;
}

export const fullName = (p: { firstName: string | null; lastName: string | null }) =>
  [p.firstName, p.lastName].filter(Boolean).join(' ') || '—';

/** Monday (studio date) of the week containing `at`. */
export function mondayOf(at: Date, tz: string) {
  const d = zonedDate(at, tz);
  return addDays(d, 1 - isoWeekday(d));
}

/** [from, to) in UTC of the studio week starting on `monday`. */
export function weekRange(monday: string, tz: string) {
  return {
    from: zonedTimeToUtc(monday, '00:00', tz).toISOString(),
    to: zonedTimeToUtc(addDays(monday, 7), '00:00', tz).toISOString(),
  };
}

/** Value for <input type="datetime-local"> in studio time, and back to an ISO instant. */
export function toLocalInput(iso: string, tz: string) {
  return `${zonedDate(new Date(iso), tz)}T${fmtTime(iso, tz)}`;
}
export function fromLocalInput(value: string, tz: string) {
  const [date, time] = value.split('T') as [string, string];
  return zonedTimeToUtc(date, time.slice(0, 5), tz).toISOString();
}
