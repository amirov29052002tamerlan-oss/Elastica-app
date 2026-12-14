import { HttpStatus, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { AppException } from './app-exception.js';
import { toApiError } from './http-error.filter.js';

describe('toApiError', () => {
  it('maps a domain error to its code and status', () => {
    const [status, body] = toApiError(
      new AppException('NO_SEATS', 'Session is full', HttpStatus.CONFLICT, { sessionId: 'x' }),
    );
    expect(status).toBe(409);
    expect(body).toEqual({
      code: 'NO_SEATS',
      message: 'Session is full',
      details: { sessionId: 'x' },
    });
  });

  it('maps zod errors to VALIDATION_FAILED', () => {
    const result = z.object({ a: z.number() }).safeParse({ a: 'x' });
    const [status, body] = toApiError(result.error);
    expect(status).toBe(400);
    expect(body.code).toBe('VALIDATION_FAILED');
  });

  it('maps Nest HTTP errors by status', () => {
    expect(toApiError(new NotFoundException())[1].code).toBe('NOT_FOUND');
  });

  it('hides unknown errors', () => {
    const [status, body] = toApiError(new Error('db password leaked'));
    expect(status).toBe(500);
    expect(body).toEqual({ code: 'INTERNAL', message: 'Internal error' });
  });
});
