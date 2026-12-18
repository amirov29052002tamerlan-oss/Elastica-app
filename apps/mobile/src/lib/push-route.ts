/** Screen to open from a push notification's data (types from the API notifications module). */
export function pushRoute(data: Record<string, unknown> | undefined | null): string | null {
  if (!data) return null;
  const str = (k: string) => (typeof data[k] === 'string' ? (data[k] as string) : null);
  if (data.type === 'booking_no_show') return '/bookings';
  const orderId = str('orderId');
  if (orderId) return `/order/${orderId}`;
  const sessionId = str('sessionId');
  if (sessionId) return `/session/${sessionId}`;
  const membershipId = str('membershipId');
  if (membershipId) return `/membership/${membershipId}`;
  return null;
}
