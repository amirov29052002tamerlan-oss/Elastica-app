import { addDays, normalizePhone, zonedDate, zonedParts, zonedTimeToUtc } from '@elastica/shared';
import type {
  AltegioAttendance,
  AltegioMembership,
  AltegioMembershipType,
  AltegioSetBalance,
} from './client/types.js';

// Altegio ↔ Elastica conversions. Everything that depends on the exact Altegio format is here,
// so a difference found on the real account is fixed in one place (and its unit test).

const DAY_MS = 86_400_000;

/** Altegio local time «YYYY-MM-DD HH:MM[:SS]» (or ISO with an offset) → UTC instant. */
export function parseAltegioTime(value: string, timeZone: string): Date {
  const v = value.trim();
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(v)) return new Date(v);
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(v);
  if (!m) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return zonedTimeToUtc(v, '00:00', timeZone);
    throw new Error(`Unexpected Altegio date: ${v}`);
  }
  const at = zonedTimeToUtc(m[1]!, `${m[2]}:${m[3]}`, timeZone);
  return new Date(at.getTime() + Number(m[4] ?? 0) * 1000);
}

/** UTC instant → Altegio local time «YYYY-MM-DD HH:MM:SS». */
export function formatAltegioTime(at: Date, timeZone: string): string {
  const p = zonedParts(at, timeZone);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${two(p.month)}-${two(p.day)} ${two(p.hour)}:${two(p.minute)}:${two(p.second)}`;
}

/** Studio date (YYYY-MM-DD) of an Altegio date string. */
export function altegioDate(value: string, timeZone: string): string {
  return zonedDate(parseAltegioTime(value, timeZone), timeZone);
}

/**
 * Our `expires_at` is the studio midnight that ends the last valid day; Altegio gives the
 * last valid moment (…23:59:59) or that midnight. Both become the midnight.
 */
export function altegioExpiry(value: string, timeZone: string): Date {
  const at = parseAltegioTime(value, timeZone);
  const p = zonedParts(at, timeZone);
  if (p.hour === 0 && p.minute === 0 && p.second === 0) return at;
  return zonedTimeToUtc(addDays(zonedDate(at, timeZone), 1), '00:00', timeZone);
}

/**
 * Event length → minutes. The create endpoint documents seconds; a value under 5 minutes in
 * seconds makes no sense for a class, so small numbers are read as minutes.
 */
export function eventMinutes(length: number): number {
  if (!length || length <= 0) return 55;
  return length >= 300 ? Math.round(length / 60) : Math.round(length);
}

/** Altegio period (1 day, 2 week, 3 month, 4 year) → days. */
export function periodToDays(period: number | null | undefined, unit: number | null | undefined) {
  if (!period || period <= 0) return null;
  switch (unit) {
    case 2:
      return period * 7;
    case 3:
      return period * 30;
    case 4:
      return period * 365;
    default:
      return period;
  }
}

/** E.164 for Kazakhstan / Russia numbers (+7), else null (reported, not imported). */
export function altegioPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  return normalizePhone(phone);
}

/** Name for matching: lower case, ё = е, single spaces. */
export function normName(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ').trim();
}

/** Altegio «Анна Ким» or name + surname → first / last name. */
export function splitName(name: string | null | undefined, surname?: string | null) {
  const n = (name ?? '').trim();
  const s = (surname ?? '').trim();
  if (s) return { firstName: n || null, lastName: s };
  const [first, ...rest] = n.split(/\s+/);
  return { firstName: first || null, lastName: rest.join(' ') || null };
}

export function birthDate(c: {
  birth_day?: number | null;
  birth_month?: number | null;
  birth_year?: number | null;
}): Date | null {
  if (!c.birth_day || !c.birth_month || !c.birth_year) return null;
  const d = new Date(Date.UTC(c.birth_year, c.birth_month - 1, c.birth_day));
  return d.getUTCDate() === c.birth_day ? d : null;
}

/**
 * The balance of a membership (or the size of a type) in our terms.
 * - united: one counter for every covered service;
 * - single: one service or category with its own counter (behaves the same);
 * - unlimited;
 * - split: several separate counters, which our model has no place for (decision 6).
 */
export type AltegioBalance =
  | { kind: 'unlimited' }
  | { kind: 'united'; count: number }
  | { kind: 'single'; count: number; serviceId: string }
  | { kind: 'split' };

export function balanceOf(m: AltegioMembership | AltegioMembershipType): AltegioBalance {
  if (m.is_united_balance_unlimited) return { kind: 'unlimited' };
  if (m.is_united_balance) return { kind: 'united', count: m.united_balance_services_count ?? 0 };
  const links = m.balance_container?.links ?? [];
  if (links.length > 0 && links.every((l) => l.is_unlimited)) return { kind: 'unlimited' };
  if (links.length === 1) {
    const target = links[0]!.service ?? links[0]!.category;
    return { kind: 'single', count: links[0]!.count ?? 0, serviceId: target?.id ?? '' };
  }
  if (links.length === 0) return { kind: 'united', count: m.united_balance_services_count ?? 0 };
  return { kind: 'split' };
}

/** Visits left in our terms (null = unlimited, undefined = cannot be expressed). */
export function visitsLeftOf(m: AltegioMembership): number | null | undefined {
  const b = balanceOf(m);
  if (b.kind === 'unlimited') return null;
  if (b.kind === 'split') return undefined;
  return b.count;
}

/** set_balance body that makes Altegio show `left` visits. */
export function setBalanceBody(m: AltegioMembership, left: number): AltegioSetBalance | null {
  const b = balanceOf(m);
  if (b.kind === 'united') return { united_balance_services_count: left };
  if (b.kind === 'single') {
    return { services_balance_count: [{ service_id: Number(b.serviceId), balance: left }] };
  }
  return null;
}

/** Covered Altegio services and categories of a type (for our class types). */
export function coveredTargets(t: AltegioMembershipType) {
  const services = new Set<string>();
  const categories = new Set<string>();
  for (const l of t.balance_container?.links ?? []) {
    if (l.service?.id) services.add(l.service.id);
    if (l.category?.id) categories.add(l.category.id);
  }
  return { services, categories };
}

/** Our activation mode: Altegio expiration type 2 = from the first use. */
export function activationOf(t: AltegioMembershipType): 'on_purchase' | 'on_first_visit' {
  return t.expiration_type_id === 2 ? 'on_first_visit' : 'on_purchase';
}

export function freezeDaysOf(t: AltegioMembershipType): number {
  if (!t.allow_freeze) return 0;
  return periodToDays(t.freeze_limit, t.freeze_limit_unit_id ?? 1) ?? 0;
}

/** Our booking status → Altegio attendance. */
export function attendanceOf(status: string): AltegioAttendance | null {
  switch (status) {
    case 'booked':
      return 2;
    case 'attended':
      return 1;
    case 'no_show':
      return -1;
    default:
      return null; // cancelled, late_cancel: the appointment is deleted
  }
}

/**
 * Days of validity from the Altegio activation date to our expiry (set_period), counted
 * like our own validity: activation day + N days = the midnight that ends it.
 */
export function periodDays(activated: string, expiresAt: Date, timeZone: string): number {
  const from = Date.parse(`${altegioDate(activated, timeZone)}T00:00:00Z`);
  const to = Date.parse(`${zonedDate(expiresAt, timeZone)}T00:00:00Z`);
  return Math.max(1, Math.round((to - from) / DAY_MS));
}
