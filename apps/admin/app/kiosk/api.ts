'use client';

import { ApiRequestError, configureApiClient } from '@elastica/api-client';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

let configured = false;
/** The kiosk has no staff session: requests carry X-Kiosk-Token instead of a bearer token. */
export function ensureApiClient() {
  if (configured) return;
  configureApiClient({ baseUrl: API_URL });
  configured = true;
}

export const kioskHeaders = (token: string) => ({ headers: { 'X-Kiosk-Token': token } });

export function errorCode(err: unknown): string {
  return err instanceof ApiRequestError ? err.code : 'INTERNAL';
}
