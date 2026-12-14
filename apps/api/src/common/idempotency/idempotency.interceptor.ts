import { createHash } from 'node:crypto';
import {
  type CallHandler,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { from, type Observable, of, switchMap, catchError, throwError } from 'rxjs';
import { AppException } from '../errors/app-exception.js';
import type { AuthUser } from '../auth/auth-user.js';
import { REDIS } from '../redis/redis.module.js';
import { IDEMPOTENCY_HEADER, parseIdempotencyKey } from './idempotency.js';

const TTL_SEC = 24 * 60 * 60;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

interface Stored {
  state: 'pending' | 'done';
  fingerprint: string;
  status?: number;
  body?: unknown;
}

/**
 * Replays the first successful response for a repeated Idempotency-Key, so a double tap or a
 * retry on a bad connection does not create duplicates. Keys are scoped to the caller and route.
 * A request still running with the same key gets IDEMPOTENCY_CONFLICT; a failed one frees the key.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    if (!MUTATING.has(req.method)) return next.handle();
    const raw = req.headers[IDEMPOTENCY_HEADER];
    if (raw === undefined) return next.handle();
    const key = parseIdempotencyKey(raw);
    if (!key) {
      throw new AppException(
        'VALIDATION_FAILED',
        'Idempotency-Key must be 8-128 chars of [A-Za-z0-9_-]',
        HttpStatus.BAD_REQUEST,
      );
    }

    const scope = req.user?.id ?? `anon:${req.ip}`;
    const redisKey = `idem:${scope}:${req.method}:${req.route?.path ?? req.path}:${key}`;
    const fingerprint = createHash('sha256')
      .update(`${req.originalUrl}\n${JSON.stringify(req.body ?? null)}`)
      .digest('hex');

    return from(this.claim(redisKey, fingerprint)).pipe(
      switchMap((existing) => {
        if (existing) {
          if (existing.fingerprint !== fingerprint || existing.state === 'pending') {
            throw new AppException(
              'IDEMPOTENCY_CONFLICT',
              existing.state === 'pending'
                ? 'A request with this Idempotency-Key is in progress'
                : 'Idempotency-Key was used with a different request',
              HttpStatus.CONFLICT,
            );
          }
          res.status(existing.status ?? 200);
          res.setHeader('Idempotent-Replayed', 'true');
          return of(existing.body);
        }
        return next.handle().pipe(
          switchMap(async (body) => {
            const done: Stored = { state: 'done', fingerprint, status: res.statusCode, body };
            await this.redis.set(redisKey, JSON.stringify(done), 'EX', TTL_SEC);
            return body;
          }),
          catchError((err) =>
            from(this.redis.del(redisKey)).pipe(switchMap(() => throwError(() => err))),
          ),
        );
      }),
    );
  }

  /** Atomically takes the key. Returns the stored entry if someone already did. */
  private async claim(redisKey: string, fingerprint: string): Promise<Stored | null> {
    const pending: Stored = { state: 'pending', fingerprint };
    const ok = await this.redis.set(redisKey, JSON.stringify(pending), 'EX', TTL_SEC, 'NX');
    if (ok === 'OK') return null;
    const raw = await this.redis.get(redisKey);
    return raw ? (JSON.parse(raw) as Stored) : null;
  }
}
