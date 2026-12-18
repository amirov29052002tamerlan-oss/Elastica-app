// Generated from openapi.json by orval (`pnpm generate`): typed functions and TanStack Query
// hooks per API tag, plus models. The transport is ./http.ts.
export * from './generated/auth/auth';
export * from './generated/bookings/bookings';
export * from './generated/checkins/checkins';
export * from './generated/clients/clients';
export * from './generated/content/content';
export * from './generated/health/health';
export * from './generated/kiosk/kiosk';
export * from './generated/memberships/memberships';
export * from './generated/notifications/notifications';
export * from './generated/schedule/schedule';
export * from './generated/settings/settings';
export * from './generated/waitlist/waitlist';
export * from './generated/model';
export { configureApiClient, apiFetch, type ApiClientConfig, type ApiResponse } from './http';
export { ApiRequestError, type ApiErrorBody } from './errors';
