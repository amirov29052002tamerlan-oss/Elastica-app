import { zonedDate } from '@elastica/shared';
import type { AltegioMismatchField } from '@elastica/shared';
import type { AltegioMembership } from '../client/types.js';
import { altegioExpiry, visitsLeftOf } from '../mapper.js';

export interface OurMembership {
  status: string;
  visitsLeft: number | null;
  expiresAt: Date | null;
}

export interface MembershipDiff {
  field: Extract<AltegioMismatchField, 'balance' | 'expires' | 'frozen'>;
  ours: string | null;
  theirs: string | null;
}

/**
 * Where Altegio differs from us for one linked membership: visits left, the expiry date
 * (studio date) and the freeze. A cancelled (refunded) membership must show 0 visits there.
 * Expired memberships are compared by balance only: Altegio expires them by itself.
 */
export function diffMembership(
  ours: OurMembership,
  theirs: AltegioMembership,
  timeZone: string,
): MembershipDiff[] {
  const out: MembershipDiff[] = [];
  const oursLeft = ours.status === 'cancelled' ? 0 : ours.visitsLeft;
  const theirsLeft = visitsLeftOf(theirs);
  if (oursLeft !== null && theirsLeft !== undefined && theirsLeft !== oursLeft) {
    out.push({ field: 'balance', ours: String(oursLeft), theirs: String(theirsLeft ?? '∞') });
  }
  const live = ours.status === 'active' || ours.status === 'frozen';
  if (live) {
    const frozen = ours.status === 'frozen';
    if (frozen !== !!theirs.is_frozen) {
      out.push({ field: 'frozen', ours: String(frozen), theirs: String(!!theirs.is_frozen) });
    }
    if (ours.expiresAt && theirs.expiration_date) {
      const a = zonedDate(new Date(ours.expiresAt.getTime() - 1), timeZone);
      const b = zonedDate(
        new Date(altegioExpiry(theirs.expiration_date, timeZone).getTime() - 1),
        timeZone,
      );
      if (a !== b) out.push({ field: 'expires', ours: a, theirs: b });
    }
  }
  return out;
}
