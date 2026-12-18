import { Inject, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import {
  addDays,
  liveWatchSchema,
  type SeatsEvent,
  WS_NAMESPACES,
  zonedDate,
  zonedTimeToUtc,
} from '@elastica/shared';
import { Clock } from '../../common/clock.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SeatEvents } from '../schedule/seat-events.js';
import { SettingsService } from '../settings/settings.service.js';
import { seatCounts } from './seat-counts.js';

const sessionRoom = (id: string) => `s:${id}`;
const dayRoom = (branchId: string, date: string) => `d:${branchId}:${date}`;

/**
 * Live seat counters for the schedule («Счётчик мест обновляется в реальном времени»).
 * Public: only numbers, no names. The client emits `watch` with the sessions on screen (or a
 * branch day) and gets `seats` events; each `watch` replaces the previous one.
 */
@WebSocketGateway({ namespace: WS_NAMESPACES.live })
export class LiveGateway implements OnGatewayInit, OnModuleDestroy {
  /** Set on shutdown: a push still in flight must not hit the closed Redis adapter. */
  private closing = false;

  private readonly logger = new Logger(LiveGateway.name);
  @WebSocketServer() private ns!: Namespace;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SeatEvents) private readonly seats: SeatEvents,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  afterInit() {
    // not awaited: a slow socket push must not hold up a booking
    this.seats.onChanged((sessionId) => {
      void this.publish(sessionId).catch((err: Error) =>
        this.logger.error(`seats push failed for ${sessionId}: ${err.message}`),
      );
    });
  }

  onModuleDestroy() {
    this.closing = true;
  }

  async publish(sessionId: string) {
    const [c] = await seatCounts(this.prisma, [sessionId], this.clock.now());
    if (!c) return;
    const s = await this.settings.get(c.branchId);
    if (this.closing) return;
    const event: SeatsEvent = {
      sessionId: c.sessionId,
      capacity: c.capacity,
      booked: c.booked,
      free: c.free,
      waitlist: c.waitlist,
    };
    this.ns
      .to([sessionRoom(sessionId), dayRoom(c.branchId, zonedDate(c.startsAt, s.timezone))])
      .emit('seats', event);
  }

  /** Ack: current counters of what is now watched. */
  @SubscribeMessage('watch')
  async watch(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    const parsed = liveWatchSchema.safeParse(body);
    if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
    const { sessionIds = [], branchId, date } = parsed.data;
    for (const room of socket.rooms) if (room !== socket.id) await socket.leave(room);

    const rooms = sessionIds.map(sessionRoom);
    let ids = [...sessionIds];
    if (branchId && date) {
      rooms.push(dayRoom(branchId, date));
      const s = await this.settings.get(branchId);
      const day = await this.prisma.classSession.findMany({
        where: {
          branchId,
          startsAt: {
            gte: zonedTimeToUtc(date, '00:00', s.timezone),
            lt: zonedTimeToUtc(addDays(date, 1), '00:00', s.timezone),
          },
        },
        select: { id: true },
      });
      ids = [...new Set([...ids, ...day.map((d) => d.id)])];
    }
    await socket.join(rooms);
    const counts = await seatCounts(this.prisma, ids, this.clock.now());
    return {
      ok: true,
      seats: counts.map(({ sessionId, capacity, booked, free, waitlist }): SeatsEvent => ({
        sessionId,
        capacity,
        booked,
        free,
        waitlist,
      })),
    };
  }
}
