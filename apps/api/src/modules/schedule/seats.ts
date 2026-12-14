import { SEAT_TAKING_STATUSES } from '@elastica/shared';
import type { Tx } from '../../common/db/tx.js';

/** Bookings that occupy a seat (booked, attended). */
export function seatsTaken(tx: Tx, sessionId: string) {
  return tx.booking.count({
    where: { sessionId, status: { in: [...SEAT_TAKING_STATUSES] } },
  });
}

/** Seats held for waitlist offers that are still open (optionally not counting one user's). */
export function seatsHeld(tx: Tx, sessionId: string, now: Date, exceptUserId?: string) {
  return tx.waitlistEntry.count({
    where: {
      sessionId,
      status: 'offered',
      offeredUntil: { gt: now },
      ...(exceptUserId ? { userId: { not: exceptUserId } } : {}),
    },
  });
}
