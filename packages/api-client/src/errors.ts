import type { ApiError } from '@elastica/shared';

export type ApiErrorBody = ApiError;

/** A non-2xx API response. `code` is translated on the client via i18n key `errors.<code>`. */
export class ApiRequestError extends Error {
  readonly code: ApiError['code'];
  readonly details?: Record<string, unknown>;

  constructor(
    readonly status: number,
    body: ApiErrorBody,
  ) {
    super(body.message);
    this.name = 'ApiRequestError';
    this.code = body.code;
    this.details = body.details;
  }
}
