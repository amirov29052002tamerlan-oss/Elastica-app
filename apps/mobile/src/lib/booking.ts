const MIN = 60_000;
const HOUR = 60 * MIN;

/** Cancelling now burns the visit (CLAUDE.md, «Отмена ученицей»): less than free_cancel_hours left. */
export function isLateCancel(startsAt: string, now: Date, freeCancelHours: number): boolean {
  return new Date(startsAt).getTime() - now.getTime() < freeCancelHours * HOUR;
}

export type CheckinWindow =
  { state: 'before'; opensAt: Date } | { state: 'open'; closesAt: Date } | { state: 'closed' };

/** QR check-in window: from -checkin_open_min to +checkin_close_min around the start. */
export function checkinWindow(
  startsAt: string,
  now: Date,
  openMin: number,
  closeMin: number,
): CheckinWindow {
  const start = new Date(startsAt).getTime();
  const opensAt = new Date(start - openMin * MIN);
  const closesAt = new Date(start + closeMin * MIN);
  if (now < opensAt) return { state: 'before', opensAt };
  if (now <= closesAt) return { state: 'open', closesAt };
  return { state: 'closed' };
}

/** The booking for the home card: the next one that has not ended yet. */
export function nextBooking<
  B extends { status: string; session: { startsAt: string; endsAt: string } },
>(bookings: readonly B[] | undefined, now: Date): B | null {
  return (
    [...(bookings ?? [])]
      .filter((b) => b.status === 'booked' && new Date(b.session.endsAt) > now)
      .sort((a, b) => a.session.startsAt.localeCompare(b.session.startsAt))[0] ?? null
  );
}

/**
 * Kiosk QR text: `EK1.<branch>.<device>.<iat>.<nonce>.<sig>` (apps/api checkins/qr-token.ts).
 * Anything else (a client code, a link, a random QR) is not sent to the server.
 */
export function parseKioskQr(data: string): string | null {
  const token = data.trim();
  return /^EK1(\.[A-Za-z0-9_-]+){5}$/.test(token) && token.length <= 400 ? token : null;
}
