import { HttpStatus } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { AppException } from '../errors/app-exception.js';

/**
 * Fixed-window counter in Redis: at most `limit` hits per `windowSec` for one key.
 * Throws RATE_LIMITED with `retryAfterSec` once the limit is passed.
 */
export async function enforceRateLimit(
  redis: Redis,
  key: string,
  limit: number,
  windowSec: number,
): Promise<void> {
  const k = `rl:${key}`;
  const [[, count], [, ttl]] = (await redis.multi().incr(k).ttl(k).exec()) as [
    [unknown, number],
    [unknown, number],
  ];
  if (ttl < 0) await redis.expire(k, windowSec);
  if (count > limit) {
    throw new AppException('RATE_LIMITED', 'Too many requests', HttpStatus.TOO_MANY_REQUESTS, {
      retryAfterSec: ttl > 0 ? ttl : windowSec,
    });
  }
}
