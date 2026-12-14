// Mutating endpoints accept an `Idempotency-Key` header (CLAUDE.md, "Архитектурные правила").
// Stage 1 adds the Redis-backed interceptor; stage 0 only fixes the header name and format.

export const IDEMPOTENCY_HEADER = 'idempotency-key';

const KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

export function parseIdempotencyKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return KEY_RE.test(value) ? value : null;
}
