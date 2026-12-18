import type { ClientOrder } from '@elastica/api-client';

/** What the order screen shows for an order. */
export type OrderView = 'waiting' | 'manual' | 'paid' | 'expired' | 'failed' | 'refunded';

export function orderView(o: Pick<ClientOrder, 'status' | 'manual'>): OrderView {
  switch (o.status) {
    case 'pending':
      return o.manual ? 'manual' : 'waiting';
    case 'paid':
      return 'paid';
    case 'expired':
      return 'expired';
    case 'refunded':
      return 'refunded';
    default:
      return 'failed';
  }
}

/** Poll every 3 s while the payment is still open (CLAUDE.md, «Оплата», step 5). */
export const POLL_MS = 3_000;
export const shouldPoll = (o: Pick<ClientOrder, 'status'> | undefined) =>
  !o || o.status === 'pending';

/** Whole seconds left to pay, never below zero. */
export function secondsLeft(expiresAt: string, now: Date): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / 1000));
}

/** 14:59 style countdown. */
export function mmss(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * The order kept on the device while the client pays: shown on Home after a restart until it
 * is paid, failed or expired (and a day at most).
 */
export function keepPending(
  saved: { id: string; savedAt: number } | null,
  order: Pick<ClientOrder, 'id' | 'status'> | undefined,
  now: number,
): boolean {
  if (!saved || now - saved.savedAt > 24 * 3_600_000) return false;
  if (!order || order.id !== saved.id) return true;
  return order.status === 'pending';
}
