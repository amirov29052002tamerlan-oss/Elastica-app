import { Injectable, Logger } from '@nestjs/common';

export interface PushMessage {
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

/** What the push service said about one device. */
export interface PushResult {
  /** Index of the message in the call. */
  message: number;
  token: string;
  ok: boolean;
  /** Id to ask for a delivery receipt later; null when the channel has no receipts. */
  ticketId: string | null;
  error?: string;
}

/** Delivery channel for push notifications: Expo in production, a mock in development. */
export abstract class PushSender {
  /**
   * True when sending goes over the network: a booking then answers without waiting for it.
   */
  abstract readonly remote: boolean;
  /** Never throws for a refused device or an unavailable service: that is in the results. */
  abstract send(messages: readonly PushMessage[]): Promise<PushResult[]>;
}

/** Development and tests: keeps messages in memory and logs them (no personal data). */
@Injectable()
export class MockPushSender extends PushSender {
  private readonly logger = new Logger('MockPush');
  readonly remote = false;
  readonly sent: PushMessage[] = [];

  async send(messages: readonly PushMessage[]) {
    this.sent.push(...messages);
    const devices = messages.reduce((n, m) => n + m.tokens.length, 0);
    this.logger.debug(`push: ${messages.length} message(s) to ${devices} device(s)`);
    return messages.flatMap((m, message) =>
      m.tokens.map((token) => ({ message, token, ok: true, ticketId: null })),
    );
  }
}
