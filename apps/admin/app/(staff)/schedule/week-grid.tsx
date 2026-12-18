'use client';

import type { AdminSession } from '@elastica/api-client';
import { zonedTimeToUtc } from '@elastica/shared';
import Link from 'next/link';
import { fmtDay, fmtTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { fillRatio, layoutWeek } from '@/lib/week';
import { cn } from '@/lib/utils';

const PX = 1.1; // pixels per minute

/** Week grid: days as columns, rooms side by side inside a day. Click a free slot to add a class. */
export function WeekGrid({
  monday,
  sessions,
  rooms,
  tz,
  today,
  onSlot,
}: {
  monday: string;
  sessions: AdminSession[];
  rooms: Array<{ id: string; name: string }>;
  tz: string;
  today: string;
  onSlot?: (startsAt: string, roomId: string) => void;
}) {
  const t = useT();
  const g = layoutWeek(monday, sessions, tz, rooms);
  const hours = Array.from({ length: g.endHour - g.startHour }, (_, i) => g.startHour + i);
  const height = (g.endHour - g.startHour) * 60 * PX;

  const slotAt = (day: string, roomId: string, offsetY: number) => {
    const min = Math.floor(offsetY / PX / 30) * 30 + g.startHour * 60;
    const hh = String(Math.floor(min / 60)).padStart(2, '0');
    const mm = String(min % 60).padStart(2, '0');
    onSlot?.(zonedTimeToUtc(day, `${hh}:${mm}`, tz).toISOString(), roomId);
  };

  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
      <div className="flex min-w-[900px]">
        <div className="w-14 shrink-0 border-r border-border">
          <div className="h-14 border-b border-border" />
          <div className="relative" style={{ height }}>
            {hours.map((h) => (
              <div
                key={h}
                className="absolute right-2 -translate-y-2 text-xs text-muted"
                style={{ top: (h - g.startHour) * 60 * PX }}
              >
                {String(h).padStart(2, '0')}:00
              </div>
            ))}
          </div>
        </div>
        {g.days.map((day, di) => (
          <div key={day} className="min-w-0 flex-1 border-r border-border last:border-r-0">
            <div
              className={cn(
                'flex h-14 flex-col items-center justify-center border-b border-border text-sm',
                day === today && 'bg-accent/10 font-semibold text-accent',
              )}
            >
              <span className="capitalize">{fmtDay(day)}</span>
              {g.rooms.length > 1 ? (
                <span className="flex w-full justify-around text-[10px] text-muted">
                  {g.rooms.map((r) => (
                    <span key={r.id} className="truncate px-1">
                      {r.name}
                    </span>
                  ))}
                </span>
              ) : null}
            </div>
            <div className="relative flex" style={{ height }}>
              {hours.map((h) => (
                <div
                  key={h}
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 border-t border-border/60"
                  style={{ top: (h - g.startHour) * 60 * PX }}
                />
              ))}
              {g.rooms.map((room, ri) => (
                <div
                  key={room.id}
                  className="relative flex-1 border-r border-dashed border-border/50 last:border-r-0"
                  onClick={
                    onSlot
                      ? (e) => {
                          if (e.target !== e.currentTarget) return;
                          slotAt(day, room.id, e.nativeEvent.offsetY);
                        }
                      : undefined
                  }
                  title={onSlot ? t('schedule.clickToAdd') : undefined}
                >
                  {g.cells[di]![ri]!.map(({ session: s, top, height: h }) => {
                    const cancelled = s.status === 'cancelled';
                    return (
                      <Link
                        key={s.id}
                        href={`/sessions/${s.id}`}
                        className={cn(
                          'absolute inset-x-0.5 overflow-hidden rounded-lg border-l-4 bg-surface-muted px-1.5 py-1 text-[11px] leading-tight shadow-sm hover:z-10 hover:shadow-md focus-visible:z-10',
                          cancelled && 'line-through opacity-50',
                        )}
                        style={{
                          top: top * PX,
                          height: Math.max(22, h * PX - 2),
                          borderLeftColor: s.classType.color,
                        }}
                        aria-label={`${fmtTime(s.startsAt, tz)} ${s.classType.nameRu}, ${s.booked}/${s.capacity}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold">{fmtTime(s.startsAt, tz)}</span>
                          <span
                            className={cn(
                              s.booked >= s.capacity && !cancelled && 'font-semibold text-danger',
                            )}
                          >
                            {s.booked}/{s.capacity}
                          </span>
                        </div>
                        <div className="truncate font-medium">{s.classType.nameRu}</div>
                        <div className="truncate text-muted">{s.trainer.firstName}</div>
                        <div
                          aria-hidden
                          className="absolute inset-x-0 bottom-0 h-0.5 bg-accent/70"
                          style={{ width: `${fillRatio(s.booked, s.capacity) * 100}%` }}
                        />
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
