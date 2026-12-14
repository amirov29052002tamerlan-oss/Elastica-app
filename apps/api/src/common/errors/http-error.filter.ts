import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiError, ErrorCode } from '@elastica/shared';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { AppException } from './app-exception.js';

const STATUS_TO_CODE: Partial<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_FAILED',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
};

/** Every error leaves the API as { code, message, details }. */
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const [status, body] = toApiError(exception);
    if (status >= 500) this.logger.error(exception);
    res.status(status).json(body);
  }
}

export function toApiError(exception: unknown): [number, ApiError] {
  if (exception instanceof AppException) {
    return [
      exception.status,
      { code: exception.code, message: exception.message, details: exception.details },
    ];
  }
  if (exception instanceof ZodError) {
    return [
      HttpStatus.BAD_REQUEST,
      {
        code: 'VALIDATION_FAILED',
        message: 'Validation failed',
        details: { issues: exception.issues },
      },
    ];
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    return [status, { code: STATUS_TO_CODE[status] ?? 'INTERNAL', message: exception.message }];
  }
  return [HttpStatus.INTERNAL_SERVER_ERROR, { code: 'INTERNAL', message: 'Internal error' }];
}
