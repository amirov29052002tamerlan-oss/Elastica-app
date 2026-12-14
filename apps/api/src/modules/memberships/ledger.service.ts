import { Injectable } from '@nestjs/common';
import type { LedgerOp } from '@elastica/shared';
import type { Tx } from '../../common/db/tx.js';

export interface LedgerInput {
  deltaVisits?: number;
  deltaReserved?: number;
  deltaDays?: number;
  bookingId?: string | null;
  actorId?: string | null;
  comment?: string | null;
}

export interface Balance {
  visitsLeft: number | null;
  reserved: number;
}

type MembershipRef = { id: string; visitsTotal: number | null };

/**
 * The only way to change a membership balance (CLAUDE.md, «Бизнес-правила»).
 * Each call writes one row to membership_ledger and recomputes the cached
 * visits_left / reserved from the whole ledger in the same transaction.
 *
 * Semantics: reserve (reserved +1), release (reserved -1), debit (visits -1, reserved -1),
 * refund after a debit (visits +1). Unlimited memberships keep reserved but not visits.
 */
@Injectable()
export class LedgerService {
  async apply(
    tx: Tx,
    membershipId: string,
    op: LedgerOp,
    input: LedgerInput = {},
  ): Promise<Balance> {
    await tx.membershipLedger.create({
      data: {
        membershipId,
        op,
        deltaVisits: input.deltaVisits ?? 0,
        deltaReserved: input.deltaReserved ?? 0,
        deltaDays: input.deltaDays ?? 0,
        bookingId: input.bookingId ?? null,
        actorId: input.actorId ?? null,
        comment: input.comment ?? null,
      },
    });
    const [row] = await tx.$queryRaw<Array<{ visits_left: number | null; reserved: number }>>`
      UPDATE memberships m
      SET visits_left = CASE WHEN m.visits_total IS NULL THEN NULL ELSE s.v END,
          reserved = s.r,
          updated_at = now()
      FROM (
        SELECT COALESCE(SUM(delta_visits), 0)::int AS v, COALESCE(SUM(delta_reserved), 0)::int AS r
        FROM membership_ledger WHERE membership_id = ${membershipId}::uuid
      ) s
      WHERE m.id = ${membershipId}::uuid
      RETURNING m.visits_left, m.reserved`;
    if (!row) throw new Error(`Membership ${membershipId} not found`);
    return { visitsLeft: row.visits_left, reserved: row.reserved };
  }

  reserve(tx: Tx, m: MembershipRef, bookingId: string, actorId: string | null) {
    return this.apply(tx, m.id, 'reserve', { deltaReserved: 1, bookingId, actorId });
  }

  release(tx: Tx, m: MembershipRef, bookingId: string, actorId: string | null, comment?: string) {
    return this.apply(tx, m.id, 'release', { deltaReserved: -1, bookingId, actorId, comment });
  }

  /** Final write-off of a reserved visit: check-in, late cancel or no-show. */
  debit(tx: Tx, m: MembershipRef, bookingId: string, actorId: string | null, comment?: string) {
    return this.apply(tx, m.id, 'debit', {
      deltaVisits: m.visitsTotal === null ? 0 : -1,
      deltaReserved: -1,
      bookingId,
      actorId,
      comment,
    });
  }

  /** Gives back a debited visit (studio cancelled the class). */
  refund(tx: Tx, m: MembershipRef, bookingId: string, actorId: string | null, comment?: string) {
    return this.apply(tx, m.id, 'refund', {
      deltaVisits: m.visitsTotal === null ? 0 : 1,
      bookingId,
      actorId,
      comment,
    });
  }
}
