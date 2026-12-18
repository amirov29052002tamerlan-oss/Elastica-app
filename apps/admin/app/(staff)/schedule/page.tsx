'use client';

import { scheduleAdminCopyWeek } from '@elastica/api-client';
import { addDays, zonedDate } from '@elastica/shared';
import { ChevronLeft, ChevronRight, Copy, Plus, Repeat } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { PageHeader, Skeleton } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { unwrap } from '@/lib/api';
import { fmtDay, mondayOf, weekRange } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMutate } from '@/lib/staff/mutate';
import { qk, useRooms, useSessions } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';
import { type SessionDraft, SessionForm } from './session-form';
import { WeekGrid } from './week-grid';

export default function SchedulePage() {
  const t = useT();
  const toast = useToast();
  const { branch, tz } = useStaff();
  const [monday, setMonday] = useState(() => mondayOf(new Date(), tz));
  const range = weekRange(monday, tz);
  const sessions = useSessions({ ...range, branchId: branch?.id });
  const rooms = useRooms(branch?.id);
  const [draft, setDraft] = useState<SessionDraft | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const today = zonedDate(new Date(), tz);

  const copy = useMutate(
    () =>
      unwrap(
        scheduleAdminCopyWeek({
          branchId: branch!.id,
          fromWeek: monday,
          toWeek: addDays(monday, 7),
        }),
      ),
    {
      invalidate: [qk.sessions],
      onSuccess: (r) => {
        setCopyOpen(false);
        toast(t('schedule.copied', { created: r.created, skipped: r.skipped }));
        setMonday(addDays(monday, 7));
      },
    },
  );

  return (
    <>
      <PageHeader
        title={t('schedule.title')}
        actions={
          <>
            <Link href="/schedule/templates">
              <Button variant="outline">
                <Repeat className="size-4" aria-hidden />
                {t('schedule.templates')}
              </Button>
            </Link>
            <Button
              variant="outline"
              onClick={() => setCopyOpen(true)}
              disabled={!sessions.data?.length}
            >
              <Copy className="size-4" aria-hidden />
              {t('schedule.copyWeek')}
            </Button>
            <Button onClick={() => setDraft({ startsAt: new Date().toISOString() })}>
              <Plus className="size-4" aria-hidden />
              {t('schedule.newSession')}
            </Button>
          </>
        }
      >
        <div className="mt-3 flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label={t('schedule.prevWeek')}
            onClick={() => setMonday(addDays(monday, -7))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setMonday(mondayOf(new Date(), tz))}>
            {t('schedule.thisWeek')}
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={t('schedule.nextWeek')}
            onClick={() => setMonday(addDays(monday, 7))}
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="ml-2 text-sm font-medium" aria-live="polite">
            {fmtDay(monday)} — {fmtDay(addDays(monday, 6))}
          </span>
        </div>
      </PageHeader>
      {sessions.isLoading || rooms.isLoading ? (
        <Skeleton className="h-[600px]" />
      ) : (
        <WeekGrid
          monday={monday}
          sessions={sessions.data ?? []}
          rooms={(rooms.data ?? []).filter((r) => r.isActive)}
          tz={tz}
          today={today}
          onSlot={(startsAt, roomId) => setDraft({ startsAt, roomId })}
        />
      )}
      <SessionForm open={!!draft} draft={draft ?? undefined} onClose={() => setDraft(null)} />
      <Dialog
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        title={t('schedule.copyWeek')}
        footer={
          <>
            <Button variant="outline" onClick={() => setCopyOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button disabled={copy.isPending} onClick={() => copy.mutate(undefined)}>
              {t('schedule.copyConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm">
          {t('schedule.copyText', {
            from: `${fmtDay(monday)} — ${fmtDay(addDays(monday, 6))}`,
            to: `${fmtDay(addDays(monday, 7))} — ${fmtDay(addDays(monday, 13))}`,
          })}
        </p>
      </Dialog>
    </>
  );
}
