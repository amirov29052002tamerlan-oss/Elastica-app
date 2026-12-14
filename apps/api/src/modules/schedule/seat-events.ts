import { Injectable, Logger } from '@nestjs/common';

type Listener = (sessionId: string) => Promise<void> | void;

/**
 * In-process events about seats. `freed`: a seat became available (cancellation, capacity up),
 * the waitlist reacts. `changed`: the free-seat count changed; the WebSocket gateway for the
 * live counter subscribes here in stage 2. Emitting awaits the listeners, so callers and tests
 * see their effects; listener errors are logged and never fail the emitting action.
 */
@Injectable()
export class SeatEvents {
  private readonly logger = new Logger(SeatEvents.name);
  private readonly freedListeners: Listener[] = [];
  private readonly changedListeners: Listener[] = [];

  onFreed(l: Listener) {
    this.freedListeners.push(l);
  }

  onChanged(l: Listener) {
    this.changedListeners.push(l);
  }

  async freed(sessionId: string) {
    await this.run(this.freedListeners, sessionId);
    await this.changed(sessionId);
  }

  async changed(sessionId: string) {
    await this.run(this.changedListeners, sessionId);
  }

  private async run(listeners: Listener[], sessionId: string) {
    for (const l of listeners) {
      try {
        await l(sessionId);
      } catch (err) {
        this.logger.error(`seat listener failed for ${sessionId}: ${(err as Error).message}`);
      }
    }
  }
}
