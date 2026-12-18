import { type Daypart, zonedDate, zonedParts } from '@elastica/shared';

/** The fields of a schedule session the app logic uses (a subset of the API `Session`). */
export interface SessionLike {
  id: string;
  startsAt: string;
  free: number;
  status: string;
  classType: { id: string; goals: string[] };
  trainer: { id: string };
}

export interface ScheduleFilters {
  classTypeIds: string[];
  trainerIds: string[];
  dayparts: Daypart[];
  onlyFree: boolean;
  myGoal: boolean;
}

export const EMPTY_FILTERS: ScheduleFilters = {
  classTypeIds: [],
  trainerIds: [],
  dayparts: [],
  onlyFree: false,
  myGoal: false,
};

/** Studio-local hour borders, the same as the API filter: morning < 12, day < 17, evening. */
export function daypartOf(iso: string, tz: string): Daypart {
  const h = zonedParts(new Date(iso), tz).hour;
  return h < 12 ? 'morning' : h < 17 ? 'day' : 'evening';
}

/** «Подходит вам»: the class type serves at least one of the client's goals. */
export function suitsGoals(s: Pick<SessionLike, 'classType'>, goals: readonly string[]): boolean {
  return goals.length > 0 && s.classType.goals.some((g) => goals.includes(g));
}

export function activeFilterCount(f: ScheduleFilters): number {
  return (
    f.classTypeIds.length +
    f.trainerIds.length +
    f.dayparts.length +
    Number(f.onlyFree) +
    Number(f.myGoal)
  );
}

/** Sessions of one studio day that pass the filters, by start time. */
export function sessionsForDay<S extends SessionLike>(
  sessions: readonly S[],
  date: string,
  tz: string,
  f: ScheduleFilters,
  goals: readonly string[],
): S[] {
  return sessions
    .filter((s) => zonedDate(new Date(s.startsAt), tz) === date)
    .filter((s) => !f.classTypeIds.length || f.classTypeIds.includes(s.classType.id))
    .filter((s) => !f.trainerIds.length || f.trainerIds.includes(s.trainer.id))
    .filter((s) => !f.dayparts.length || f.dayparts.includes(daypartOf(s.startsAt, tz)))
    .filter((s) => !f.onlyFree || s.free > 0)
    .filter((s) => !f.myGoal || suitsGoals(s, goals))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** Apply a live seat counter to a cached list without refetching it. */
export function applySeats<
  S extends { id: string; free: number; capacity: number; booked: number; waitlist: number },
>(
  sessions: readonly S[] | undefined,
  e: { sessionId: string; free: number; capacity: number; booked: number; waitlist: number },
): S[] | undefined {
  if (!sessions?.some((s) => s.id === e.sessionId)) return sessions as S[] | undefined;
  return sessions.map((s) =>
    s.id === e.sessionId
      ? { ...s, free: e.free, capacity: e.capacity, booked: e.booked, waitlist: e.waitlist }
      : s,
  );
}
