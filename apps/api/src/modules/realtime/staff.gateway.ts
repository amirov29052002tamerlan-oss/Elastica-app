import { Inject, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import { type Role, WS_NAMESPACES } from '@elastica/shared';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CheckinEvents } from '../checkins/checkin-events.js';
import { CheckinsService } from '../checkins/checkins.service.js';
import { SeatEvents } from '../schedule/seat-events.js';

const rosterRoom = (sessionId: string) => `r:${sessionId}`;
const watchSchema = z.object({ sessionId: z.uuid() });

/**
 * Trainer and admin screens: connect with { auth: { accessToken } }, emit `roster:watch`
 * { sessionId } and get `roster` (a booking's status or check-in changed, with the details)
 * and `roster:changed` (someone booked or cancelled: reload the list).
 */
@WebSocketGateway({ namespace: WS_NAMESPACES.staff })
export class StaffGateway implements OnGatewayInit {
  private readonly logger = new Logger(StaffGateway.name);
  @WebSocketServer() private ns!: Namespace;

  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CheckinsService) private readonly checkins: CheckinsService,
    @Inject(CheckinEvents) private readonly events: CheckinEvents,
    @Inject(SeatEvents) private readonly seats: SeatEvents,
  ) {}

  afterInit(ns: Namespace) {
    ns.use((socket, next) => {
      const token = (socket.handshake.auth as { accessToken?: unknown } | undefined)?.accessToken;
      if (typeof token !== 'string') return next(new Error('UNAUTHORIZED'));
      this.jwt
        .verifyAsync<{ sub: string; roles: Role[]; typ?: string }>(token)
        .then((p) => {
          const staff = p.roles.some((r) => r === 'trainer' || r === 'admin' || r === 'owner');
          if (p.typ !== 'access') return next(new Error('UNAUTHORIZED'));
          if (!staff) return next(new Error('FORBIDDEN'));
          socket.data.user = { id: p.sub, roles: p.roles } satisfies AuthUser;
          next();
        })
        .catch(() => next(new Error('UNAUTHORIZED')));
    });
    this.events.onRoster((e) => {
      this.ns.to(rosterRoom(e.sessionId)).emit('roster', e);
    });
    this.seats.onChanged((sessionId) => {
      this.ns.to(rosterRoom(sessionId)).emit('roster:changed', { sessionId });
    });
  }

  @SubscribeMessage('roster:watch')
  async watch(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    const parsed = watchSchema.safeParse(body);
    if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
    const session = await this.prisma.classSession.findUnique({
      where: { id: parsed.data.sessionId },
      select: { trainer: { select: { userId: true } } },
    });
    if (!session) return { ok: false, code: 'NOT_FOUND' };
    try {
      this.checkins.assertCanManage(socket.data.user as AuthUser, session.trainer.userId);
    } catch (err) {
      if (err instanceof AppException) return { ok: false, code: err.code };
      this.logger.error((err as Error).message);
      return { ok: false, code: 'INTERNAL' };
    }
    await socket.join(rosterRoom(parsed.data.sessionId));
    return { ok: true };
  }
}
