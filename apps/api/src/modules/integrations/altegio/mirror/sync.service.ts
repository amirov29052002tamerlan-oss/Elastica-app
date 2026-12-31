import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { AltegioTask, AltegioTasksQuery } from '@elastica/shared';
import { AppException } from '../../../../common/errors/app-exception.js';
import { Clock } from '../../../../common/clock.js';
import { isUniqueViolation } from '../../../../common/db/tx.js';
import { PrismaService } from '../../../../prisma/prisma.service.js';
import { SettingsService } from '../../../settings/settings.service.js';
import { AltegioGateway } from '../altegio.gateway.js';
import { type AltegioApi, AltegioError } from '../client/altegio-client.js';
import type { AltegioMembership } from '../client/types.js';
import { attendanceOf, formatAltegioTime, periodDays, setBalanceBody } from '../mapper.js';
import { diffMembership } from './diff.js';

/** Not an error: there is nothing to do in Altegio for this entity. */
export class SkipSync extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

const MIN = 60_000;
const STALE_MS = 10 * MIN;
const BASE_DELAY_MS = 5_000;
const MAX_DELAY_MS = 60 * MIN;

interface ClaimedTask {
  id: string;
  entity: 'booking' | 'membership' | 'session';
  entity_id: string;
  attempts: number;
}

/**
 * Mirror mode (CLAUDE.md «Интеграция с Altegio»): repeats our changes in Altegio.
 * Database triggers put a task in altegio_sync_tasks in the same transaction as a booking,
 * membership or class change; this worker (BullMQ job `altegio-sync`) takes due tasks, reads
 * the current state of the entity and makes Altegio match it. Balances are set as absolute
 * values, so repeating a task is harmless and a missed one is fixed by the next.
 * Failures are retried with a growing delay (Retry-After wins on 429); after
 * altegio_sync_max_attempts the task is `failed` and waits for «Повторить» in the admin.
 * Nothing here ever blocks the app: the client's booking is already committed.
 */
@Injectable()
export class AltegioSyncService {
  private readonly logger = new Logger(AltegioSyncService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AltegioGateway) private readonly gateway: AltegioGateway,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** One pass of the queue; returns the number of tasks handled. */
  async processDue(now: Date = this.clock.now(), limit = 50): Promise<number> {
    if (!this.gateway.configured) return 0; // tasks wait until the tokens are there
    await this.releaseStale(now);
    const s = await this.settings.get();
    const tasks = await this.claim(now, limit);
    if (!tasks.length) return 0;
    const api = this.gateway.api({ retries: 0 });
    for (const t of tasks) {
      if (s.altegio_mode !== 'mirror') {
        await this.done(t, 'skipped', 'mode_off', now);
        continue;
      }
      try {
        const result = await this.syncEntity(api, t.entity, t.entity_id);
        await this.done(t, 'sent', result, now);
      } catch (e) {
        if (e instanceof SkipSync) await this.done(t, 'skipped', e.reason, now);
        else await this.failed(t, e, now, s.altegio_sync_max_attempts);
      }
    }
    return tasks.length;
  }

  syncEntity(api: AltegioApi, entity: ClaimedTask['entity'], id: string): Promise<string> {
    switch (entity) {
      case 'session':
        return this.syncSession(api, id);
      case 'booking':
        return this.syncBooking(api, id);
      case 'membership':
        return this.syncMembership(api, id);
    }
  }

  // ---------- entities ----------

  /** Group event: created, updated or deleted to match our class. */
  async syncSession(api: AltegioApi, id: string): Promise<string> {
    const s = await this.prisma.classSession.findUnique({
      where: { id },
      include: { branch: true, trainer: true, classType: true },
    });
    if (!s) throw new SkipSync('not_found');
    const loc = s.branch.altegioId;
    if (!loc) throw new SkipSync('branch_not_linked');
    if (s.status === 'cancelled') {
      if (!s.altegioId) throw new SkipSync('not_linked');
      await api.deleteEvent(loc, s.altegioId);
      return 'event_deleted';
    }
    if (s.status === 'completed') throw new SkipSync('past');
    if (!s.trainer.altegioId) throw new SkipSync('trainer_not_linked');
    if (!s.classType.altegioId) throw new SkipSync('class_type_not_linked');
    const input = {
      date: formatAltegioTime(s.startsAt, s.branch.timezone),
      service_id: Number(s.classType.altegioId),
      team_member_id: Number(s.trainer.altegioId),
      capacity: s.capacity,
      length: Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 1000),
      force: true,
    };
    if (s.altegioId) {
      await api.updateEvent(loc, s.altegioId, input);
      return 'event_updated';
    }
    const eventId = await api.createEvent(loc, input);
    await this.prisma.classSession.update({ where: { id }, data: { altegioId: eventId } });
    return 'event_created';
  }

  /** The client's seat in the event: created, attendance set, or deleted on cancel. */
  async syncBooking(api: AltegioApi, id: string): Promise<string> {
    const b = await this.prisma.booking.findUnique({
      where: { id },
      include: { user: true, session: { include: { branch: true } } },
    });
    if (!b) throw new SkipSync('not_found');
    const loc = b.session.branch.altegioId;
    if (!loc) throw new SkipSync('branch_not_linked');
    const attendance = attendanceOf(b.status);
    if (attendance === null) {
      if (!b.altegioId) throw new SkipSync('not_linked');
      await api.deleteAppointment(loc, b.altegioId);
      return 'appointment_deleted';
    }
    if (!b.user.altegioId) throw new SkipSync('client_not_linked');
    if (b.altegioId) {
      await api.setAttendance(loc, b.altegioId, attendance);
      return `attendance_${attendance}`;
    }
    let eventId = b.session.altegioId;
    if (!eventId) {
      // a class created here while mirroring: its event goes first
      await this.syncSession(api, b.sessionId);
      eventId = (await this.prisma.classSession.findUniqueOrThrow({ where: { id: b.sessionId } }))
        .altegioId;
      if (!eventId) throw new SkipSync('session_not_linked');
    }
    const recordId = await api.createAppointment(loc, {
      activityId: eventId,
      clientId: b.user.altegioId,
      attendance,
      apiId: b.id,
    });
    await this.prisma.booking.update({ where: { id }, data: { altegioId: recordId } });
    return 'appointment_created';
  }

  /** Balance, freeze and validity of a membership set to ours (read, compare, write). */
  async syncMembership(api: AltegioApi, id: string): Promise<string> {
    const m = await this.prisma.membership.findUnique({ where: { id } });
    if (!m) throw new SkipSync('not_found');
    if (!m.altegioId) throw new SkipSync('not_linked');
    const tz = (await this.settings.get()).timezone;
    let theirs = await this.fetchMembership(api, m.altegioId);
    const done: string[] = [];

    let diffs = diffMembership(m, theirs, tz);
    if (diffs.some((d) => d.field === 'frozen')) {
      if (m.status === 'frozen' && m.frozenUntil) {
        await api.freeze(m.altegioId, m.frozenUntil.toISOString());
        done.push('frozen');
      } else {
        await api.unfreeze(m.altegioId);
        done.push('unfrozen');
      }
      // a freeze moves the expiry in Altegio too: compare the dates again
      theirs = await this.fetchMembership(api, m.altegioId);
      diffs = diffMembership(m, theirs, tz);
    }
    for (const d of diffs) {
      if (d.field === 'balance') {
        const left = m.status === 'cancelled' ? 0 : (m.visitsLeft ?? 0);
        const body = setBalanceBody(theirs, left);
        if (!body) {
          done.push('balance_not_settable');
          continue;
        }
        await api.setBalance(m.altegioId, body);
        done.push(`balance=${left}`);
      }
      if (d.field === 'expires' && m.expiresAt && theirs.activated_date) {
        const days = periodDays(theirs.activated_date, m.expiresAt, tz);
        await api.setPeriod(m.altegioId, days);
        done.push(`period=${days}d`);
      }
    }
    return done.join(', ') || 'no_changes';
  }

  private async fetchMembership(api: AltegioApi, altegioId: string): Promise<AltegioMembership> {
    const [theirs] = await api.membershipsByIds([altegioId]);
    if (!theirs) throw new AltegioError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not in Altegio');
    return theirs;
  }

  // ---------- queue ----------

  private async releaseStale(now: Date) {
    const stale = await this.prisma.altegioSyncTask.findMany({
      where: { status: 'processing', lockedAt: { lt: new Date(now.getTime() - STALE_MS) } },
    });
    for (const t of stale) await this.backToPending(t.id, null, t.attempts, null);
  }

  private async claim(now: Date, limit: number): Promise<ClaimedTask[]> {
    return this.prisma.$queryRaw<ClaimedTask[]>`
      UPDATE altegio_sync_tasks t
      SET status = 'processing', locked_at = ${now}, updated_at = now()
      WHERE t.id IN (
        SELECT p.id FROM altegio_sync_tasks p
        WHERE p.status = 'pending' AND (p.next_attempt_at IS NULL OR p.next_attempt_at <= ${now})
          AND NOT EXISTS (
            SELECT 1 FROM altegio_sync_tasks q
            WHERE q.status = 'processing' AND q.entity = p.entity AND q.entity_id = p.entity_id)
        ORDER BY CASE p.entity WHEN 'session' THEN 0 WHEN 'booking' THEN 1 ELSE 2 END, p.created_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED)
      RETURNING t.id, t.entity, t.entity_id, t.attempts`;
  }

  private async done(t: ClaimedTask, status: 'sent' | 'skipped', result: string, now: Date) {
    await this.prisma.altegioSyncTask.update({
      where: { id: t.id },
      data: {
        status,
        result,
        lastError: null,
        lockedAt: null,
        attempts: status === 'sent' ? t.attempts + 1 : t.attempts,
        sentAt: status === 'sent' ? now : null,
      },
    });
  }

  private async failed(t: ClaimedTask, e: unknown, now: Date, maxAttempts: number) {
    const err =
      e instanceof AltegioError ? e : new AltegioError(-1, 'INTERNAL', (e as Error).message);
    if (!(e instanceof AltegioError)) {
      this.logger.error(`sync ${t.entity} ${t.entity_id}: ${(e as Error).message}`);
    }
    const lastError = `${err.code}${err.status > 0 ? ` (HTTP ${err.status})` : ''}`;
    // a 429 is Altegio asking to wait, not a failure of this task
    const attempts = err.status === 429 ? t.attempts : t.attempts + 1;
    if (!err.retryable || attempts >= maxAttempts) {
      await this.prisma.altegioSyncTask.update({
        where: { id: t.id },
        data: { status: 'failed', attempts, lastError, lockedAt: null },
      });
      return;
    }
    const delay = err.retryAfterMs ?? Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempts - 1));
    await this.backToPending(t.id, new Date(now.getTime() + delay), attempts, lastError);
  }

  /** Back in the queue, unless a newer pending task for the entity already does the same. */
  private async backToPending(
    id: string,
    at: Date | null,
    attempts: number,
    lastError: string | null,
  ) {
    try {
      await this.prisma.altegioSyncTask.update({
        where: { id },
        data: { status: 'pending', nextAttemptAt: at, attempts, lastError, lockedAt: null },
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      await this.prisma.altegioSyncTask.update({
        where: { id },
        data: { status: 'skipped', result: 'superseded', lastError, lockedAt: null },
      });
    }
  }

  // ---------- admin ----------

  async counts(now: Date = this.clock.now()) {
    const dayAgo = new Date(now.getTime() - 24 * 60 * MIN);
    const [pending, processing, failed, sentLastDay, skippedLastDay] = await Promise.all([
      this.prisma.altegioSyncTask.count({ where: { status: 'pending' } }),
      this.prisma.altegioSyncTask.count({ where: { status: 'processing' } }),
      this.prisma.altegioSyncTask.count({ where: { status: 'failed' } }),
      this.prisma.altegioSyncTask.count({ where: { status: 'sent', updatedAt: { gte: dayAgo } } }),
      this.prisma.altegioSyncTask.count({
        where: { status: 'skipped', updatedAt: { gte: dayAgo } },
      }),
    ]);
    return { pending, processing, failed, sentLastDay, skippedLastDay };
  }

  async list(q: AltegioTasksQuery): Promise<{ items: AltegioTask[]; total: number }> {
    const where = q.status ? { status: q.status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.altegioSyncTask.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.altegioSyncTask.count({ where }),
    ]);
    return {
      total,
      items: rows.map((t) => ({
        id: t.id,
        entity: t.entity as AltegioTask['entity'],
        entityId: t.entityId,
        status: t.status,
        attempts: t.attempts,
        nextAttemptAt: t.nextAttemptAt?.toISOString() ?? null,
        lastError: t.lastError,
        result: t.result,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
    };
  }

  /** «Повторить»: failed tasks go back to the queue with a fresh attempt count. */
  async retry(ids: string[] | undefined): Promise<number> {
    const rows = await this.prisma.altegioSyncTask.findMany({
      where: { status: 'failed', ...(ids ? { id: { in: ids } } : {}) },
      select: { id: true },
    });
    for (const r of rows) await this.backToPending(r.id, null, 0, null);
    return rows.length;
  }

  /** «Отправить наше значение в Altegio» from the reconciliation report. */
  async pushMembership(membershipId: string): Promise<string> {
    this.gateway.assertConfigured();
    const m = await this.prisma.membership.findUnique({ where: { id: membershipId } });
    if (!m) throw new AppException('NOT_FOUND', 'Membership not found', HttpStatus.NOT_FOUND);
    try {
      return await this.syncMembership(this.gateway.api(), membershipId);
    } catch (e) {
      if (e instanceof SkipSync) return e.reason;
      throw e;
    }
  }

  /** Cleanup: finished tasks and the request log are kept for 30 days. */
  async cleanup(now: Date = this.clock.now()): Promise<number> {
    const before = new Date(now.getTime() - 30 * 24 * 60 * MIN);
    const tasks = await this.prisma.altegioSyncTask.deleteMany({
      where: { status: { in: ['sent', 'skipped'] }, updatedAt: { lt: before } },
    });
    const log = await this.prisma.altegioApiLog.deleteMany({
      where: { createdAt: { lt: before } },
    });
    return tasks.count + log.count;
  }
}
