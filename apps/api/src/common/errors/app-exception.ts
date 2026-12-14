import { HttpStatus } from '@nestjs/common';
import type { ErrorCode } from '@elastica/shared';

/** Domain error: services throw this, the filter turns it into { code, message, details }. */
export class AppException extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status: HttpStatus = HttpStatus.UNPROCESSABLE_ENTITY,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppException';
  }
}
