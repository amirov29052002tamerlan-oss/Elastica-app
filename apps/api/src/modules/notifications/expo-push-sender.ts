import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { type PushMessage, type PushResult, PushSender } from './push-sender.js';

// Expo push service: https://docs.expo.dev/push-notifications/sending-notifications
const MESSAGES_PER_REQUEST = 100;
const RECEIPTS_PER_REQUEST = 1000;
const ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;

export interface PushReceipt {
  ok: boolean;
  error?: string;
}

interface Ticket {
  status?: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

const chunks = <T>(list: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

/** Sends through Expo to APNs and FCM. Tokens and texts never go to the log. */
export class ExpoPushSender extends PushSender {
  private readonly logger = new Logger('ExpoPush');
  readonly remote = true;

  constructor(private readonly opts: { baseUrl: string; accessToken?: string; retryMs?: number }) {
    super();
  }

  async send(messages: readonly PushMessage[]): Promise<PushResult[]> {
    const flat = messages.flatMap((m, message) => m.tokens.map((token) => ({ message, token, m })));
    const results: PushResult[] = [];
    for (const part of chunks(flat, MESSAGES_PER_REQUEST)) {
      const base = (i: number) => ({ message: part[i]!.message, token: part[i]!.token });
      try {
        const res = await this.post<Ticket[]>(
          'send',
          part.map(({ token, m }) => ({
            to: token,
            title: m.title,
            body: m.body,
            data: m.data ?? {},
            sound: 'default',
            channelId: 'default',
          })),
        );
        part.forEach((_, i) => {
          const t = res[i];
          results.push(
            t?.status === 'ok' && t.id
              ? { ...base(i), ok: true, ticketId: t.id }
              : { ...base(i), ok: false, ticketId: null, error: t?.details?.error ?? 'REFUSED' },
          );
        });
      } catch (err) {
        const error = err instanceof ExpoError ? err.code : 'UNAVAILABLE';
        this.logger.error(`push to ${part.length} device(s) failed: ${error}`);
        part.forEach((_, i) => results.push({ ...base(i), ok: false, ticketId: null, error }));
      }
    }
    return results;
  }

  /** Receipts by ticket id. A ticket without an entry has no receipt yet. */
  async receipts(ticketIds: readonly string[]): Promise<Map<string, PushReceipt>> {
    const out = new Map<string, PushReceipt>();
    for (const ids of chunks(ticketIds, RECEIPTS_PER_REQUEST)) {
      const data = await this.post<Record<string, Ticket>>('getReceipts', { ids });
      for (const [id, r] of Object.entries(data)) {
        out.set(id, r.status === 'ok' ? { ok: true } : { ok: false, error: r.details?.error });
      }
    }
    return out;
  }

  /**
   * Retries only answers that say nothing was accepted (429, 5xx gateway errors). After a
   * timeout the messages may have gone out, so sending again could notify someone twice.
   */
  private async post<T>(path: 'send' | 'getReceipts', body: unknown): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${this.opts.baseUrl}/push/${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(this.opts.accessToken ? { Authorization: `Bearer ${this.opts.accessToken}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: T };
        if (json.data === undefined) throw new ExpoError('BAD_RESPONSE');
        return json.data;
      }
      const retry = res.status === 429 || res.status === 502 || res.status === 503;
      if (!retry || attempt >= ATTEMPTS) throw new ExpoError(`HTTP_${res.status}`);
      const after = Number(res.headers.get('retry-after')) * 1000;
      await sleep(Math.min(after || (this.opts.retryMs ?? 1000) * 2 ** (attempt - 1), 30_000));
    }
  }
}

class ExpoError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
