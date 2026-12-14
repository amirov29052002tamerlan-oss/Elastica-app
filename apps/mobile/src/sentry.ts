import * as Sentry from '@sentry/react-native';
import { SENTRY_DSN } from './config';

const PHONE = /\+?7\d{10}/g;

/**
 * Crash and error reports without personal data (CLAUDE.md, «Наблюдение»): no default PII,
 * the user is sent as an id only, phone numbers are cut from messages and breadcrumbs.
 */
export function initSentry() {
  if (!SENTRY_DSN) return;
  Sentry.init({
    dsn: SENTRY_DSN,
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
      if (event.message) event.message = event.message.replace(PHONE, '[phone]');
      return event;
    },
    beforeBreadcrumb(b) {
      if (b.message) b.message = b.message.replace(PHONE, '[phone]');
      if (b.data && 'url' in b.data && typeof b.data.url === 'string')
        b.data.url = b.data.url.replace(PHONE, '[phone]');
      return b;
    },
  });
}
