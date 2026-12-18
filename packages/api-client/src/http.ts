import { type ApiErrorBody, ApiRequestError } from './errors';

export interface ApiClientConfig {
  /** e.g. https://api.elastica.kz */
  baseUrl: string;
  /** Current access token, or null when signed out. `url` is the path being called. */
  getAccessToken?: (url: string) => string | null | Promise<string | null>;
  /** Called on 401: refresh the tokens and return true to retry once. */
  onUnauthorized?: () => Promise<boolean>;
  /** Idempotency-Key for a mutating request; default: a random UUID per call. */
  idempotencyKey?: () => string;
  fetch?: typeof fetch;
}

let config: ApiClientConfig = { baseUrl: '' };

/** Set once at app start. */
export function configureApiClient(next: ApiClientConfig) {
  config = next;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function randomKey() {
  return (
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

/** What generated functions return: orval's fetch contract. */
export interface ApiResponse<T> {
  data: T;
  status: number;
  headers: Headers;
}

/**
 * The single transport of the generated client: base URL, bearer token, Idempotency-Key on
 * mutations, one retry after a token refresh, and API errors as ApiRequestError { code, ... }.
 */
export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const doFetch = config.fetch ?? fetch;
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (MUTATING.has(method) && !headers.has('Idempotency-Key')) {
    headers.set('Idempotency-Key', (config.idempotencyKey ?? randomKey)());
  }

  const send = async () => {
    const token = await config.getAccessToken?.(url);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    else headers.delete('Authorization');
    return doFetch(`${config.baseUrl}${url}`, { ...init, method, headers });
  };

  let res = await send();
  // auth endpoints never retry: a failing refresh must not wait for another refresh
  const isAuthCall = url.startsWith('/auth/');
  if (
    res.status === 401 &&
    !isAuthCall &&
    config.onUnauthorized &&
    (await config.onUnauthorized())
  ) {
    res = await send();
  }
  const text = res.status === 204 ? '' : await res.text();
  const body: unknown = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    throw new ApiRequestError(
      res.status,
      (body ?? { code: 'INTERNAL', message: res.statusText }) as ApiErrorBody,
    );
  }
  return { data: body, status: res.status, headers: res.headers } as T;
}

export default apiFetch;
