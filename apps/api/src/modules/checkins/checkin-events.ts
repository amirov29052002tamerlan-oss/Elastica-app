import { Injectable, Logger } from '@nestjs/common';
import type { KioskCheckinEvent, RosterEvent } from '@elastica/shared';

type Handler<T> = (event: T) => Promise<void> | void;

/**
 * In-process events of check-ins and kiosk devices, for the WebSocket gateways.
 * Emitting never fails the action: handler errors are logged.
 */
@Injectable()
export class CheckinEvents {
  private readonly logger = new Logger(CheckinEvents.name);
  private readonly checkin: Handler<{ branchId: string; feed: KioskCheckinEvent }>[] = [];
  private readonly roster: Handler<RosterEvent>[] = [];
  private readonly revoked: Handler<{ deviceId: string }>[] = [];

  onCheckin(h: Handler<{ branchId: string; feed: KioskCheckinEvent }>) {
    this.checkin.push(h);
  }
  onRoster(h: Handler<RosterEvent>) {
    this.roster.push(h);
  }
  onDeviceRevoked(h: Handler<{ deviceId: string }>) {
    this.revoked.push(h);
  }

  checkedIn(e: { branchId: string; feed: KioskCheckinEvent }) {
    return this.run(this.checkin, e);
  }
  rosterChanged(e: RosterEvent) {
    return this.run(this.roster, e);
  }
  deviceRevoked(e: { deviceId: string }) {
    return this.run(this.revoked, e);
  }

  private async run<T>(handlers: Handler<T>[], e: T) {
    for (const h of handlers) {
      try {
        await h(e);
      } catch (err) {
        this.logger.error(`checkin event handler failed: ${(err as Error).message}`);
      }
    }
  }
}
