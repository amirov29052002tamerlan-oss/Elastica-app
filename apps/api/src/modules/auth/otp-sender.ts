import { Injectable, Logger } from '@nestjs/common';

/** Delivers a one-time code by SMS or WhatsApp. Real gateways are chosen with the studio. */
export abstract class OtpSender {
  abstract send(phone: string, code: string): Promise<void>;
}

/**
 * Development and tests: the code goes to the API log (never in production, see AuthModule)
 * and is kept in memory so tests can read it.
 */
@Injectable()
export class MockOtpSender extends OtpSender {
  private readonly logger = new Logger('MockOtp');
  private readonly last = new Map<string, string>();

  async send(phone: string, code: string) {
    this.last.set(phone, code);
    this.logger.log(`OTP for ${phone.slice(0, 4)}***${phone.slice(-2)}: ${code}`);
  }

  lastCode(phone: string): string | undefined {
    return this.last.get(phone);
  }
}
