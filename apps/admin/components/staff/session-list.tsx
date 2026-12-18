'use client';

import type { AdminSession } from '@elastica/api-client';
import { zonedDate } from '@elastica/shared';
import Link from 'next/link';
import { Badge, Card, EmptyState, SkeletonRows } from '@/components/ui/misc';
import { fmtDay, fmtTime, fullName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useStaff } from '@/lib/staff/session';
import { cn } from '@/lib/utils';

/** Sessions grouped by studio day, each a link to its roster. */
export function SessionList({
  sessions,
  loading,
  showTrainer = true,
  groupByDay = true,
  empty,
}: {
  sessions: AdminSession[] | undefined;
  loading: boolean;
  showTrainer?: boolean;
  groupByDay?: boolean;
  empty: string;
}) {
  const t = useT();
  const { tz, locale } = useStaff();
  if (loading) return <SkeletonRows />;
  if (!sessions?.length) return <EmptyState title={empty} />;
  const days = new Map<string, AdminSession[]>();
  for (const s of [...sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const d = zonedDate(new Date(s.startsAt), tz);
    days.set(d, [...(days.get(d) ?? []), s]);
  }
  const now = Date.now();
  return (
    <div className="flex flex-col gap-6">
      {[...days].map(([day, list]) => (
        <section key={day}>
          {groupByDay ? (
            <h2 className="mb-2 text-sm font-semibold text-muted uppercase">
              {fmtDay(day, locale)}
            </h2>
          ) : null}
          <div className="flex flex-col gap-2">
            {list.map((s) => {
              const past = Date.parse(s.endsAt) < now;
              const live = !past && Date.parse(s.startsAt) - 30 * 60_000 < now;
              return (
                <Link key={s.id} href={`/sessions/${s.id}`} data-testid="session-row">
                  <Card
                    className={cn(
                      'flex flex-wrap items-center gap-4 p-4 hover:border-accent',
                      s.status === 'cancelled' && 'opacity-60',
                      live && 'border-accent',
                    )}
                  >
                    <span className="w-14 text-lg font-bold tabular-nums">
                      {fmtTime(s.startsAt, tz)}
                    </span>
                    <span
                      className="h-10 w-1 rounded-full"
                      style={{ background: s.classType.color }}
                      aria-hidden
                    />
                    <span className="min-w-40 flex-1">
                      <span className="block font-semibold">{s.classType.nameRu}</span>
                      <span className="block text-sm text-muted">
                        {showTrainer ? `${fullName(s.trainer)} · ` : ''}
                        {s.room.name} · {t('common.min', { n: s.durationMin })}
                      </span>
                    </span>
                    {s.status === 'cancelled' ? (
                      <Badge tone="danger">{t('sessionStatus.cancelled')}</Badge>
                    ) : (
                      <span className="flex items-center gap-2 text-sm">
                        <Badge tone={s.booked >= s.capacity ? 'warning' : 'neutral'}>
                          {t('session.bookedOf', { n: s.booked, cap: s.capacity })}
                        </Badge>
                        {s.attended ? (
                          <Badge tone="success">{t('session.attendedN', { n: s.attended })}</Badge>
                        ) : null}
                        {s.waitlist ? (
                          <Badge>{t('session.waitlistN', { n: s.waitlist })}</Badge>
                        ) : null}
                        {live ? <Badge tone="accent">{t('session.now')}</Badge> : null}
                      </span>
                    )}
                  </Card>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
