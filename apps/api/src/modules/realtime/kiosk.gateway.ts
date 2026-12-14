import { Inject, Logger } from '@nestjs/common';
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { WS_NAMESPACES } from '@elastica/shared';
import { AppException } from '../../common/errors/app-exception.js';
import { CheckinEvents } from '../checkins/checkin-events.js';
import { type AuthKiosk, KioskService } from '../checkins/kiosk.service.js';
import { SettingsService } from '../settings/settings.service.js';

const branchRoom = (id: string) => `b:${id}`;
const deviceRoom = (id: string) => `k:${id}`;

/**
 * The kiosk tablet: connects with { auth: { kioskToken } }, receives a new `qr` every
 * `qr_rotate_sec` and a `checkin` for every check-in in its branch. A revoked device gets
 * `revoked` and is disconnected. A bad token fails the connection with the error code as message.
 */
@WebSocketGateway({ namespace: WS_NAMESPACES.kiosk })
export class KioskGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(KioskGateway.name);
  private readonly timers = new Map<string, NodeJS.Timeout>();
  @WebSocketServer() private ns!: Namespace;

  constructor(
    @Inject(KioskService) private readonly kiosks: KioskService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(CheckinEvents) private readonly events: CheckinEvents,
  ) {}

  afterInit(ns: Namespace) {
    ns.use((socket, next) => {
      const token = (socket.handshake.auth as { kioskToken?: unknown } | undefined)?.kioskToken;
      this.kiosks
        .authenticate(typeof token === 'string' ? token : undefined)
        .then((kiosk) => {
          socket.data.kiosk = kiosk;
          next();
        })
        .catch((err: unknown) =>
          next(new Error(err instanceof AppException ? err.code : 'UNAUTHORIZED')),
        );
    });
    this.events.onCheckin((e) => {
      this.ns.to(branchRoom(e.branchId)).emit('checkin', e.feed);
    });
    this.events.onDeviceRevoked(({ deviceId }) => {
      this.ns.to(deviceRoom(deviceId)).emit('revoked');
      this.ns.in(deviceRoom(deviceId)).disconnectSockets(true);
    });
  }

  async handleConnection(socket: Socket) {
    const kiosk = socket.data.kiosk as AuthKiosk | undefined;
    if (!kiosk) return;
    await socket.join([branchRoom(kiosk.branchId), deviceRoom(kiosk.deviceId)]);
    const s = await this.settings.get(kiosk.branchId);
    await this.sendQr(socket, kiosk);
    this.timers.set(
      socket.id,
      setInterval(() => void this.sendQr(socket, kiosk), s.qr_rotate_sec * 1000),
    );
  }

  handleDisconnect(socket: Socket) {
    clearInterval(this.timers.get(socket.id));
    this.timers.delete(socket.id);
  }

  private async sendQr(socket: Socket, kiosk: AuthKiosk) {
    try {
      socket.emit('qr', await this.kiosks.issueQr(kiosk));
    } catch (err) {
      this.logger.error(`qr push failed for ${kiosk.deviceId}: ${(err as Error).message}`);
    }
  }
}
