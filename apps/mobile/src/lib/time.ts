import { type Locale, addDays, isoWeekday, zonedDate, zonedParts } from '@elastica/shared';

// Times come from the API in UTC; the app always shows them in the studio time zone,
// whatever zone the phone is in.

const pad = (n: number) => String(n).padStart(2, '0');

export function formatTime(iso: string | Date, tz: string): string {
  const p = zonedParts(new Date(iso), tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** 15.01 */
export function formatShortDate(iso: string | Date, tz: string): string {
  const p = zonedParts(new Date(iso), tz);
  return `${pad(p.day)}.${pad(p.month)}`;
}

/** 15.01.2027 */
export function formatDate(iso: string | Date, tz: string): string {
  const p = zonedParts(new Date(iso), tz);
  return `${pad(p.day)}.${pad(p.month)}.${p.year}`;
}

const WEEKDAYS: Record<Locale, string[]> = {
  ru: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
  kk: ['Дс', 'Сс', 'Ср', 'Бс', 'Жм', 'Сб', 'Жс'],
};

const MONTHS: Record<Locale, string[]> = {
  ru: [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
  ],
  kk: [
    'қаңтар',
    'ақпан',
    'наурыз',
    'сәуір',
    'мамыр',
    'маусым',
    'шілде',
    'тамыз',
    'қыркүйек',
    'қазан',
    'қараша',
    'желтоқсан',
  ],
};

export function weekdayShort(date: string, locale: Locale): string {
  return WEEKDAYS[locale][isoWeekday(date) - 1]!;
}

/** «15 января» / «15 қаңтар» for a YYYY-MM-DD date. */
export function dayMonth(date: string, locale: Locale): string {
  const [, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[locale][m - 1]}`;
}

export interface Day {
  date: string; // YYYY-MM-DD, studio time
  weekday: string;
  day: number;
}

/** The day strip of the schedule: `count` studio days starting today. */
export function dayStrip(now: Date, tz: string, count: number, locale: Locale): Day[] {
  const today = zonedDate(now, tz);
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(today, i);
    return { date, weekday: weekdayShort(date, locale), day: Number(date.slice(8)) };
  });
}

/** Countdown text parts: «2 ч 15 мин» style, rounded up to the minute. */
export function untilParts(
  target: Date,
  now: Date,
): { days: number; hours: number; minutes: number } {
  const ms = Math.max(0, target.getTime() - now.getTime());
  const total = Math.ceil(ms / 60_000);
  return {
    days: Math.floor(total / 1440),
    hours: Math.floor((total % 1440) / 60),
    minutes: total % 60,
  };
}

export function formatUntil(target: Date, now: Date, locale: Locale): string {
  const { days, hours, minutes } = untilParts(target, now);
  const u = locale === 'kk' ? { d: 'күн', h: 'сағ', m: 'мин' } : { d: 'д', h: 'ч', m: 'мин' };
  if (days > 0) return `${days} ${u.d} ${hours} ${u.h}`;
  if (hours > 0) return `${hours} ${u.h} ${minutes} ${u.m}`;
  return `${minutes} ${u.m}`;
}
