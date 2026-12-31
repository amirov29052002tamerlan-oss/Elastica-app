import type { Redis } from 'ioredis';

/**
 * Altegio allows 200 requests a minute or 5 a second from one IP (developer.alteg.io).
 * The counters live in Redis, so every API instance and the import share one budget.
 * A slot is taken atomically only when both windows have room; otherwise the caller waits
 * for the window to turn and tries again.
 */
const TAKE = `
local s = tonumber(redis.call('GET', KEYS[1]) or '0')
local m = tonumber(redis.call('GET', KEYS[2]) or '0')
if s >= tonumber(ARGV[1]) then return redis.call('PTTL', KEYS[1]) end
if m >= tonumber(ARGV[2]) then return redis.call('PTTL', KEYS[2]) end
redis.call('INCR', KEYS[1]); redis.call('PEXPIRE', KEYS[1], 1000)
redis.call('INCR', KEYS[2]); redis.call('PEXPIRE', KEYS[2], 60000)
return 0
`;

export interface RateLimits {
  perSecond: number;
  perMinute: number;
}

export const ALTEGIO_LIMITS: RateLimits = { perSecond: 5, perMinute: 200 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class AltegioRateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly limits: RateLimits = ALTEGIO_LIMITS,
    private readonly prefix = 'altegio:rl',
  ) {}

  /** Resolves when a request may go out. */
  async acquire(): Promise<void> {
    for (;;) {
      const now = Date.now();
      const sec = Math.floor(now / 1000);
      const min = Math.floor(now / 60_000);
      const wait = (await this.redis.eval(
        TAKE,
        2,
        `${this.prefix}:s:${sec}`,
        `${this.prefix}:m:${min}`,
        this.limits.perSecond,
        this.limits.perMinute,
      )) as number;
      if (wait === 0) return;
      // the key may have no TTL yet (-1) or be gone (-2): wait for the next second
      await sleep(wait > 0 ? Math.min(wait, 60_000) + 5 : 50);
    }
  }
}
