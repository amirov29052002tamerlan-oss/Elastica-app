import type { MembershipStatus } from '@elastica/shared';

export interface CandidateMembership {
  id: string;
  status: MembershipStatus;
  visitsTotal: number | null;
  visitsLeft: number | null;
  reserved: number;
  startsAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  classTypeIds: string[];
  maxPerDay: number | null;
  maxPerWeek: number | null;
}

export type Ineligible =
  'class_type' | 'status' | 'dates' | 'no_visits' | 'day_limit' | 'week_limit';

/**
 * Can this membership pay for a class of `classTypeId` starting at `startsAt`?
 * `usedToday` / `usedThisWeek` are active bookings on it in the class's studio day / week.
 * Not yet activated memberships (activation on first visit) fit any date in the booking window.
 */
export function checkEligibility(
  m: CandidateMembership,
  session: { classTypeId: string; startsAt: Date },
  usage: { usedToday: number; usedThisWeek: number } = { usedToday: 0, usedThisWeek: 0 },
): Ineligible | null {
  if (!m.classTypeIds.includes(session.classTypeId)) return 'class_type';
  if (m.status !== 'active' && m.status !== 'pending_activation') return 'status';
  if (m.status === 'active') {
    if (!m.startsAt || !m.expiresAt) return 'dates';
    if (session.startsAt < m.startsAt || session.startsAt >= m.expiresAt) return 'dates';
  }
  if (m.visitsTotal !== null && (m.visitsLeft ?? 0) - m.reserved <= 0) return 'no_visits';
  if (m.maxPerDay !== null && usage.usedToday >= m.maxPerDay) return 'day_limit';
  if (m.maxPerWeek !== null && usage.usedThisWeek >= m.maxPerWeek) return 'week_limit';
  return null;
}

/** Order of preference: active ones expiring first, then not yet activated (oldest first). */
export function byPreference(a: CandidateMembership, b: CandidateMembership): number {
  const rank = (m: CandidateMembership) => (m.status === 'active' ? 0 : 1);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (a.status === 'active') {
    const d = (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity);
    if (d !== 0) return d;
  }
  return a.createdAt.getTime() - b.createdAt.getTime();
}
