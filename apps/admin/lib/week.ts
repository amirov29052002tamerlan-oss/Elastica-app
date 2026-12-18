import { addDays, zonedDate, zonedParts } from '@elastica/shared';

export interface GridSession {
  id: string;
  startsAt: string;
  endsAt: string;
  room: { id: string; name: string };
}

export interface Placed<T> {
  session: T;
  /** 0..6 from Monday */
  day: number;
  /** minutes from the top of the grid */
  top: number;
  height: number;
}

export interface WeekGrid<T> {
  days: string[];
  rooms: Array<{ id: string; name: string }>;
  /** First and last hour shown (studio time), at least 08:00–21:00. */
  startHour: number;
  endHour: number;
  /** cells[day][roomIndex] */
  cells: Array<Array<Array<Placed<T>>>>;
}

/**
 * Lays out the sessions of a week into days × rooms columns, in studio time. Rooms come from
 * the directory (also empty ones, so an admin can click a free slot) plus any room a session
 * uses that is no longer listed.
 */
export function layoutWeek<T extends GridSession>(
  monday: string,
  sessions: T[],
  tz: string,
  rooms: Array<{ id: string; name: string }>,
): WeekGrid<T> {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const allRooms = [...rooms];
  for (const s of sessions) if (!allRooms.some((r) => r.id === s.room.id)) allRooms.push(s.room);
  let startHour = 8;
  let endHour = 21;
  const placed: Array<Placed<T> & { room: number }> = [];
  for (const s of sessions) {
    const date = zonedDate(new Date(s.startsAt), tz);
    const day = days.indexOf(date);
    if (day < 0) continue;
    const p = zonedParts(new Date(s.startsAt), tz);
    const startMin = p.hour * 60 + p.minute;
    const duration = Math.max(
      15,
      Math.round((Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 60000),
    );
    startHour = Math.min(startHour, p.hour);
    endHour = Math.max(endHour, Math.min(24, Math.ceil((startMin + duration) / 60)));
    placed.push({
      session: s,
      day,
      top: startMin,
      height: duration,
      room: allRooms.findIndex((r) => r.id === s.room.id),
    });
  }
  const cells = days.map(() => allRooms.map(() => [] as Array<Placed<T>>));
  for (const p of placed) {
    cells[p.day]![p.room]!.push({
      session: p.session,
      day: p.day,
      top: p.top - startHour * 60,
      height: p.height,
    });
  }
  for (const day of cells) for (const col of day) col.sort((a, b) => a.top - b.top);
  return { days, rooms: allRooms, startHour, endHour, cells };
}

/** Share of seats taken, 0..1, for the fill bar. */
export const fillRatio = (booked: number, capacity: number) =>
  capacity > 0 ? Math.min(1, booked / capacity) : 0;
