import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { AppException } from '../../../common/errors/app-exception.js';
import { REDIS } from '../../../common/redis/redis.module.js';
import { ENV, type Env } from '../../../config/env.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { AltegioApi, type AltegioCredentials, AltegioError } from './client/altegio-client.js';
import { ALTEGIO_LIMITS, AltegioRateLimiter, type RateLimits } from './client/rate-limiter.js';

/** Test hook: transport options and rate limits of the Altegio client. */
export const ALTEGIO_OPTIONS = Symbol('ALTEGIO_OPTIONS');
export interface AltegioOptions {
  limits?: RateLimits;
  retries?: number;
  retryBaseMs?: number;
  timeoutMs?: number;
}

/**
 * Builds Altegio clients from .env: one shared rate limiter (Redis) and a request log in
 * altegio_api_log. Each import or reconciliation takes its own client, to count its requests.
 */
@Injectable()
export class AltegioGateway {
  private readonly limiter: AltegioRateLimiter;
  readonly credentials: AltegioCredentials;

  constructor(
    @Inject(ENV) env: Env,
    @Inject(REDIS) redis: Redis,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ALTEGIO_OPTIONS) private readonly options: AltegioOptions,
  ) {
    this.credentials = {
      baseUrl: env.ALTEGIO_BASE_URL,
      partnerToken: env.ALTEGIO_PARTNER_TOKEN || undefined,
      userToken: env.ALTEGIO_USER_TOKEN || undefined,
      apiKey: env.ALTEGIO_API_KEY || undefined,
      chainId: env.ALTEGIO_CHAIN_ID || undefined,
    };
    this.limiter = new AltegioRateLimiter(redis, options.limits ?? ALTEGIO_LIMITS);
  }

  get configured() {
    return AltegioApi.missing(this.credentials).length === 0;
  }

  assertConfigured() {
    const missing = AltegioApi.missing(this.credentials);
    if (missing.length) {
      throw new AppException(
        'ALTEGIO_NOT_CONFIGURED',
        'Altegio credentials are missing',
        HttpStatus.CONFLICT,
        { missing },
      );
    }
  }

  /**
   * `retries`: in-call retries of 429 / 5xx. The sync queue passes 0: it has its own backoff
   * and must not hold the worker for a long Retry-After.
   */
  api(opts: { retries?: number } = {}): AltegioApi {
    return new AltegioApi(
      this.credentials,
      this.limiter,
      async (entry) => {
        await this.prisma.altegioApiLog.create({ data: entry });
      },
      { ...this.options, ...opts },
    );
  }
}

/** An Altegio failure as an API error for the admin (never with Altegio's own text). */
export function asAppException(e: unknown): unknown {
  if (e instanceof AltegioError) {
    return new AppException(
      'ALTEGIO_UNAVAILABLE',
      'Altegio request failed',
      HttpStatus.BAD_GATEWAY,
      {
        status: e.status,
        code: e.code,
      },
    );
  }
  return e;
}
