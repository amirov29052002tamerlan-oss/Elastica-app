import { ERROR_CODES, type ErrorCode } from '@elastica/shared';

/** API error code of a failed call; network failures and unknown errors are INTERNAL. */
export function errorCode(e: unknown): ErrorCode {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' && (ERROR_CODES as readonly string[]).includes(code)
    ? (code as ErrorCode)
    : 'INTERNAL';
}

export function errorDetails<T = Record<string, unknown>>(e: unknown): T | undefined {
  return (e as { details?: T } | null)?.details;
}

/** i18n key of the message for a failed call: `errors.<CODE>`. */
export const errorKey = (e: unknown) => `errors.${errorCode(e)}` as const;
