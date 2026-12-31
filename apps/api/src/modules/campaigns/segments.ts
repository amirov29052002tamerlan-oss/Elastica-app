import { type CampaignSegment, SEGMENT_PARAMS } from '@elastica/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { BRANCH_DAYS } from '../reports/reports.service.js';

const { sql } = Prisma;
const DAY = 86_400_000;

/** The segment with the defaults filled in and parameters it does not use dropped. */
export function normalizeSegment(s: CampaignSegment): CampaignSegment {
  const d = SEGMENT_PARAMS[s.kind];
  return {
    kind: s.kind,
    ...(d.days === undefined ? {} : { days: s.days ?? d.days }),
    ...(d.visits === undefined ? {} : { visits: s.visits ?? d.visits }),
  };
}

/** Consent to news and offers; `u` is the users table. */
export const CONSENTED = sql`(u.marketing_consent_at IS NOT NULL AND u.marketing_opt_out_at IS NULL)`;

/** Clients who can get a message at all. */
export const REACHABLE = sql`('client' = ANY(u.roles::text[]) AND NOT u.is_blocked
  AND u.deleted_at IS NULL AND u.merged_into_id IS NULL)`;

/** SELECT u.id of every client in the segment at `now`, with or without consent. */
export function segmentSql(input: CampaignSegment, branchId: string | null, now: Date): Prisma.Sql {
  const { kind, days = 0, visits = 0 } = normalizeSegment(input);
  const before = (d: number) => new Date(now.getTime() - d * DAY);
  const after = (d: number) => new Date(now.getTime() + d * DAY);

  // a membership she can still come with
  const usable = sql`m.user_id = u.id AND m.status IN ('active', 'frozen', 'pending_activation')
    AND (m.expires_at IS NULL OR m.expires_at > ${now})
    AND (m.visits_total IS NULL OR m.visits_left > 0)`;
  const noUsable = sql`NOT EXISTS (SELECT 1 FROM memberships m WHERE ${usable})`;
  const attended = (extra: Prisma.Sql) => sql`
    SELECT 1 FROM bookings b JOIN class_sessions s ON s.id = b.session_id
    WHERE b.user_id = u.id AND b.status = 'attended' ${extra}`;

  const where: Record<CampaignSegment['kind'], () => Prisma.Sql> = {
    all: () => sql`TRUE`,
    // a frozen membership is a planned break, and a new one had no time to be used
    sleeping: () => sql`
      EXISTS (SELECT 1 FROM memberships m WHERE ${usable} AND m.status <> 'frozen')
      AND NOT EXISTS (SELECT 1 FROM memberships m WHERE ${usable}
        AND (m.status = 'frozen' OR m.created_at > ${before(days)}))
      AND NOT EXISTS (${attended(sql`AND s.starts_at > ${before(days)}`)})
      AND NOT EXISTS (SELECT 1 FROM bookings b JOIN class_sessions s ON s.id = b.session_id
        WHERE b.user_id = u.id AND b.status = 'booked' AND s.starts_at > ${now})`,
    // every membership she has is about to end: no reminder to someone who already renewed
    ending: () => sql`
      EXISTS (SELECT 1 FROM memberships m WHERE ${usable})
      AND NOT EXISTS (SELECT 1 FROM memberships m WHERE ${usable}
        AND (m.visits_total IS NULL OR m.visits_left > ${visits})
        AND (m.expires_at IS NULL OR m.expires_at > ${after(days)}))`,
    // used up or out of date; cancelled (refunded) ones do not count
    lapsed: () => sql`
      ${noUsable}
      AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id
        AND m.status <> 'cancelled' AND m.expires_at > ${before(days)})`,
    newcomers: () => sql`
      ${noUsable}
      AND (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id AND b.status = 'attended')
        BETWEEN 1 AND ${visits}`,
  };
  const branch = branchId
    ? sql`AND EXISTS (${attended(
        sql`AND s.branch_id = ${branchId}::uuid AND s.starts_at > ${before(BRANCH_DAYS)}`,
      )})`
    : Prisma.empty;
  return sql`SELECT u.id FROM users u WHERE ${REACHABLE} AND (${where[kind]()}) ${branch}`;
}
