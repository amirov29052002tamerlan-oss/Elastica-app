'use client';

import { ApiRequestError, configureApiClient } from '@elastica/api-client';

/**
 * Staff pages call the API through the BFF (/api/*, same origin): the Next.js server adds the
 * token from an httpOnly cookie. A 401 here means the session is over: back to sign-in.
 */
export function configureStaffClient() {
  configureApiClient({
    baseUrl: '/api',
    onUnauthorized: async () => {
      if (!window.location.pathname.startsWith('/login')) {
        window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      }
      return false;
    },
  });
}

/** Generated functions return { data, status }; most screens want the data. */
export async function unwrap<T>(p: Promise<{ data: T; status: number }>): Promise<T> {
  return (await p).data;
}

export function errorCode(err: unknown): string {
  return err instanceof ApiRequestError ? err.code : 'INTERNAL';
}

export function errorDetails(err: unknown): Record<string, unknown> | undefined {
  return err instanceof ApiRequestError ? err.details : undefined;
}
