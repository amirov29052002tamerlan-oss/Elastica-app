import { existsSync } from 'node:fs';
import { phoneSchema } from '@elastica/shared';
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3000),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url().default('redis://localhost:6379'),

    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_TTL: z.string().default('15m'),
    JWT_REFRESH_TTL_DAYS: z.coerce.number().int().default(30),

    // AES-256-GCM key (base64, 32 bytes) for branches.qr_secret_enc
    QR_SECRET_ENC_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'Must be 32 bytes, base64'),

    OTP_PROVIDER: z.enum(['mock', 'sms', 'whatsapp']).default('mock'),
    // The mock prints codes to the log: refused with NODE_ENV=production unless explicitly allowed.
    OTP_ALLOW_MOCK_IN_PRODUCTION: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    // SMS gateway of OTP_PROVIDER=sms: Mobizon (https://mobizon.kz/help/api-docs/message).
    MOBIZON_API_KEY: z.string().optional(),
    // Registered sender name; empty = the account's default (shared) name.
    MOBIZON_FROM: z.string().optional(),
    MOBIZON_BASE_URL: z.string().url().default('https://api.mobizon.kz'),
    // Sign-in for App Store / Google Play reviewers, who cannot get an SMS: this one number always
    // gets this code. Works for a client account only. Leave both empty to turn it off.
    REVIEW_LOGIN_PHONE: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
    REVIEW_LOGIN_CODE: z
      .string()
      .regex(/^\d{6}$/, 'Must be 6 digits')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    // Swagger at /docs. Off in production unless switched on.
    API_DOCS_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    // Push notifications: `mock` only logs them, `expo` sends through the Expo push service.
    PUSH_PROVIDER: z.enum(['mock', 'expo']).default('mock'),
    // Needed when «Enhanced Security for Push Notifications» is on in the Expo dashboard.
    EXPO_ACCESS_TOKEN: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    EXPO_PUSH_URL: z.string().url().default('https://exp.host/--/api/v2'),
    // Repeatable background jobs (BullMQ). Off in tests, which call the jobs directly.
    JOBS_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),

    S3_ENDPOINT: z.string().url().default('http://localhost:9000'),
    S3_REGION: z.string().default('kz-almaty-1'),
    S3_BUCKET: z.string().default('elastica'),
    S3_ACCESS_KEY: z.string().min(1),
    S3_SECRET_KEY: z.string().min(1),
    S3_PUBLIC_URL: z.string().url().optional(),

    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3001')
      .transform((v) => v.split(',').map((s) => s.trim())),

    SENTRY_DSN: z.string().url().optional().or(z.literal('')),

    // Online payments (CLAUDE.md «Оплата через Kaspi.kz»). kaspi_direct / kaspi_integrator wait for
    // the documentation from Kaspi or the chosen integrator: the API refuses to start with them.
    PAYMENT_PROVIDER: z
      .enum(['mock', 'kaspi_manual', 'kaspi_direct', 'kaspi_integrator'])
      .default('mock'),
    // The mock lets anyone "pay" with a button: refused with NODE_ENV=production unless allowed.
    PAYMENT_ALLOW_MOCK_IN_PRODUCTION: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    // HMAC key of the mock provider's webhooks and payment page links.
    MOCK_PAYMENT_SECRET: z.string().min(16).default('dev-mock-payment-secret-change-me'),
    // Address of this API as the phone and the payment provider see it (mock page, webhooks).
    PUBLIC_API_URL: z.string().url().default('http://localhost:3000'),

    // Altegio (CLAUDE.md «Интеграция с Altegio»). API v1 (group events, memberships) takes the
    // partner token of the developer account plus the user token of a studio employee; API v3
    // (clients, team members) takes an API key. Location ids live on the branches in the admin.
    ALTEGIO_BASE_URL: z.string().url().default('https://api.alteg.io/api'),
    ALTEGIO_PARTNER_TOKEN: z.string().optional(),
    ALTEGIO_USER_TOKEN: z.string().optional(),
    ALTEGIO_API_KEY: z.string().optional(),
    ALTEGIO_CHAIN_ID: z
      .string()
      .regex(/^\d+$/, 'Altegio chain id is a number')
      .optional()
      .or(z.literal('').transform(() => undefined)),
  })
  .superRefine((env, ctx) => {
    if (env.OTP_PROVIDER === 'sms' && !env.MOBIZON_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['MOBIZON_API_KEY'],
        message: 'required with OTP_PROVIDER=sms',
      });
    }
    if (!env.REVIEW_LOGIN_PHONE !== !env.REVIEW_LOGIN_CODE) {
      ctx.addIssue({
        code: 'custom',
        path: ['REVIEW_LOGIN_CODE'],
        message: 'set REVIEW_LOGIN_PHONE and REVIEW_LOGIN_CODE together',
      });
    }
    if (
      env.PAYMENT_PROVIDER === 'mock' &&
      env.NODE_ENV === 'production' &&
      !env.PAYMENT_ALLOW_MOCK_IN_PRODUCTION
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_PROVIDER'],
        message: 'mock payments are refused in production (set PAYMENT_ALLOW_MOCK_IN_PRODUCTION)',
      });
    }
    if (env.PAYMENT_PROVIDER === 'kaspi_direct' || env.PAYMENT_PROVIDER === 'kaspi_integrator') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_PROVIDER'],
        message: `${env.PAYMENT_PROVIDER} is not implemented yet: it needs the API documentation from Kaspi or the integrator (CLAUDE.md, «Оплата через Kaspi.kz»)`,
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Load .env (app folder, then repo root) and validate. Fails fast at startup. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (source === process.env) {
    for (const file of ['.env', '../../.env']) {
      if (existsSync(file)) process.loadEnvFile(file);
    }
  }
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${issues.join('\n')}`);
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
