import type { AppLink } from '@elastica/shared';

const APP_ROUTES: Record<AppLink, string> = {
  'app:schedule': '/schedule',
  'app:catalog': '/memberships?tab=catalog',
  'app:memberships': '/memberships?tab=mine',
  'app:bookings': '/bookings',
};

/** Where a banner or a mailing leads: a screen of the app or an https:// page. */
export function linkTarget(link: unknown): string | null {
  if (typeof link !== 'string') return null;
  if (Object.hasOwn(APP_ROUTES, link)) return APP_ROUTES[link as AppLink];
  return link.startsWith('https://') ? link : null;
}

/** What to open from a notification's data (types from the API notifications module). */
export function pushRoute(data: Record<string, unknown> | undefined | null): string | null {
  if (!data) return null;
  const str = (k: string) => (typeof data[k] === 'string' ? (data[k] as string) : null);
  if (data.type === 'marketing') return linkTarget(data.link);
  if (data.type === 'booking_no_show') return '/bookings';
  const orderId = str('orderId');
  if (orderId) return `/order/${orderId}`;
  const sessionId = str('sessionId');
  if (sessionId) return `/session/${sessionId}`;
  const membershipId = str('membershipId');
  if (membershipId) return `/membership/${membershipId}`;
  return null;
}
