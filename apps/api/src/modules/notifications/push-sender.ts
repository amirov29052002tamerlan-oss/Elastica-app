import { Injectable, Logger } from '@nestjs/common';

export interface PushMessage {
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

/** Delivery channel for push notifications. Expo push arrives in stage 3. */
export abstract class PushSender {
  abstract send(message: PushMessage): Promise<void>;
}

/** Development and tests: keeps messages in memory and logs them (no personal data). */
@Injectable()
export class MockPushSender extends PushSender {
  private readonly logger = new Logger('MockPush');
  readonly sent: PushMessage[] = [];

  async send(message: PushMessage) {
    this.sent.push(message);
    this.logger.debug(`push to ${message.tokens.length} device(s): ${message.title}`);
  }
}
