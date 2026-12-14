import { SEAT_TAKING_STATUSES, type SeatsEvent } from '@elastica/shared';
import type { PrismaService } from '../../prisma/prisma.service.js';

/** Seat counters of sessions, the same numbers as GET /sessions (free = capacity - booked - held). */
export async function seatCounts(
  prisma: PrismaService,
  sessionIds: string[],
  now: Date,
): Promise<Array<SeatsEvent & { branchId: string; startsAt: Date }>> {
  if (!sessionIds.length) return [];
  const sessions = await prisma.classSession.findMany({
    where: { id: { in: sessionIds } },
    select: {
      id: true,
      branchId: true,
      startsAt: true,
      capacity: true,
      status: true,
      _count: {
        select: {
          bookings: { where: { status: { in: [...SEAT_TAKING_STATUSES] } } },
          waitlist: { where: { status: { in: ['waiting', 'offered'] } } },
        },
      },
    },
  });
  const held = await prisma.waitlistEntry.groupBy({
    by: ['sessionId'],
    where: { sessionId: { in: sessionIds }, status: 'offered', offeredUntil: { gt: now } },
    _count: { _all: true },
  });
  const heldBy = new Map(held.map((h) => [h.sessionId, h._count._all]));
  return sessions.map((s) => {
    const booked = s._count.bookings;
    return {
      sessionId: s.id,
      branchId: s.branchId,
      startsAt: s.startsAt,
      capacity: s.capacity,
      booked,
      free:
        s.status === 'scheduled' ? Math.max(0, s.capacity - booked - (heldBy.get(s.id) ?? 0)) : 0,
      waitlist: s._count.waitlist,
    };
  });
}
