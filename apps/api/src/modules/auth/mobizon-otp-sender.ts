import { HttpStatus, Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app-exception.js';
import { OtpSender } from './otp-sender.js';

const TIMEOUT_MS = 10_000;

/** One text for both languages: the language of a new client is not known yet. One SMS segment. */
export const otpText = (code: string) => `Elastica: ${code} — код входа / кіру коды`;

/**
 * Codes by SMS through Mobizon: POST /service/Message/SendSmsMessage, `code: 0` = accepted
 * (https://mobizon.kz/help/api-docs/message). The code, the full number and the key never go
 * to the log. No retry here: a lost answer could mean a second paid SMS, she presses «ещё раз».
 */
export class MobizonOtpSender extends OtpSender {
  private readonly logger = new Logger('Mobizon');

  constructor(
    private readonly opts: { baseUrl: string; apiKey: string; from?: string; timeoutMs?: number },
  ) {
    super();
  }

  async send(phone: string, code: string): Promise<void> {
    // +7 is shared with Russia; the tariff and the studio are Kazakhstan only
    if (!/^\+77\d{9}$/.test(phone)) {
      throw new AppException('VALIDATION_FAILED', 'Not a Kazakhstan mobile number');
    }
    let failure: string;
    try {
      const res = await fetch(
        `${this.opts.baseUrl}/service/Message/SendSmsMessage?output=json&api=v1`,
        {
          method: 'POST',
          body: new URLSearchParams({
            apiKey: this.opts.apiKey,
            recipient: phone.slice(1),
            text: otpText(code),
            ...(this.opts.from ? { from: this.opts.from } : {}),
          }),
          signal: AbortSignal.timeout(this.opts.timeoutMs ?? TIMEOUT_MS),
        },
      );
      const body = (await res.json().catch(() => null)) as { code?: number } | null;
      if (res.ok && body?.code === 0) return;
      failure = `HTTP ${res.status}, code ${body?.code ?? 'none'}`;
    } catch (err) {
      failure = err instanceof Error ? err.name : 'network error';
    }
    this.logger.error(`SMS to ${phone.slice(0, 4)}***${phone.slice(-2)} not sent: ${failure}`);
    throw new AppException(
      'SMS_UNAVAILABLE',
      'SMS gateway did not accept the message',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
