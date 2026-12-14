import type { Prisma } from '../../generated/prisma/client.js';

/** Prisma client inside an interactive transaction. */
export type Tx = Prisma.TransactionClient;

/** Postgres error code of a failed query, if any (unwraps Prisma driver-adapter errors). */
export function pgErrorCode(err: unknown): string | undefined {
  const e = err as {
    code?: string;
    meta?: { driverAdapterError?: { cause?: { originalCode?: string; code?: string } } };
    cause?: { code?: string; originalCode?: string };
  };
  const cause = e?.meta?.driverAdapterError?.cause ?? e?.cause;
  return cause?.originalCode ?? (typeof cause?.code === 'string' ? cause.code : undefined);
}

/** True for a unique-constraint violation (Prisma P2002 or Postgres 23505). */
export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === 'P2002' || pgErrorCode(err) === '23505';
}

/** True for an exclusion-constraint violation (room / trainer overlap). */
export function isExclusionViolation(err: unknown): boolean {
  return pgErrorCode(err) === '23P01';
}

/** Serialize work for one user inside a transaction (released at commit). */
export async function lockUser(tx: Tx, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
}

/** Row lock on a class session: every change of seats goes through it. */
export async function lockSession(tx: Tx, sessionId: string) {
  await tx.$queryRaw`SELECT id FROM class_sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
}
