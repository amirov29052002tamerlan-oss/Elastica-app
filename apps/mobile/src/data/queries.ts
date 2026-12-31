import {
  type Booking,
  type CheckinScan,
  type Me,
  type UpdateMe,
  authGoals,
  authUpdateMe,
  bookingsBook,
  bookingsCancel,
  bookingsMine,
  checkinsScan,
  clientsRemove,
  clientsStats,
  contentAppConfig,
  contentBanners,
  contentClassTypes,
  contentLegal,
  contentTrainers,
  membershipsCatalog,
  membershipsFreeze,
  membershipsHistory,
  membershipsMine,
  membershipsUnfreeze,
  notificationsList,
  notificationsReadAll,
  notificationsUnread,
  ordersCancel,
  ordersCreate,
  ordersGet,
  ordersMine,
  scheduleDetail,
  scheduleList,
  waitlistAccept,
  waitlistJoin,
  waitlistLeave,
  waitlistMine,
} from '@elastica/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { POLL_MS, shouldPoll } from '../lib/order';
import { auth, useAuth } from './auth';

// TanStack Query hooks over the generated client functions. Keys are grouped so a mutation
// can refresh everything it touches.

export const qk = {
  config: ['app-config'] as const,
  goals: ['goals'] as const,
  classTypes: ['class-types'] as const,
  trainers: ['trainers'] as const,
  banners: ['banners'] as const,
  sessions: (from: string, to: string) => ['sessions', from, to] as const,
  sessionsAll: ['sessions'] as const,
  session: (id: string) => ['session', id] as const,
  sessionAll: ['session'] as const,
  bookings: (scope: 'upcoming' | 'past') => ['me', 'bookings', scope] as const,
  waitlist: ['me', 'waitlist'] as const,
  memberships: ['me', 'memberships'] as const,
  history: (id: string) => ['me', 'memberships', id, 'history'] as const,
  catalog: ['membership-types'] as const,
  stats: ['me', 'stats'] as const,
  notifications: ['me', 'notifications'] as const,
  unread: ['me', 'notifications', 'unread'] as const,
  orders: ['me', 'orders'] as const,
  order: (id: string) => ['me', 'orders', id] as const,
  legal: (kind: LegalKind) => ['legal', kind] as const,
};

export type LegalKind = 'pd_consent' | 'studio_rules' | 'privacy' | 'offer';

const signedIn = () => useAuth.getState().status === 'signedIn';
const HOUR = 3_600_000;

export const useAppConfig = () =>
  useQuery({
    queryKey: qk.config,
    queryFn: async () => (await contentAppConfig()).data,
    staleTime: HOUR,
  });

export const useGoals = () =>
  useQuery({ queryKey: qk.goals, queryFn: async () => (await authGoals()).data, staleTime: HOUR });

export const useClassTypes = () =>
  useQuery({
    queryKey: qk.classTypes,
    queryFn: async () => (await contentClassTypes()).data,
    staleTime: HOUR,
  });

export const useTrainers = () =>
  useQuery({
    queryKey: qk.trainers,
    queryFn: async () => (await contentTrainers()).data,
    staleTime: HOUR,
  });

/** Banners of the studio's branch (one branch for now) plus those for all branches. */
export const useBanners = () => {
  const branchId = useAppConfig().data?.branches[0]?.id;
  return useQuery({
    queryKey: [...qk.banners, branchId],
    queryFn: async () => (await contentBanners(branchId ? { branchId } : undefined)).data,
  });
};

export const useLegal = (kind: LegalKind) =>
  useQuery({
    queryKey: qk.legal(kind),
    queryFn: async () => (await contentLegal(kind)).data,
    staleTime: HOUR,
  });

/** Sessions in [from, to): the whole booking window is loaded once, days are cut on the client. */
export const useSessions = (from: string, to: string) => {
  const status = useAuth((s) => s.status);
  return useQuery({
    queryKey: [...qk.sessions(from, to), status],
    queryFn: async () => (await scheduleList({ from, to })).data,
    staleTime: 60_000,
  });
};

export const useSession = (id: string) => {
  const status = useAuth((s) => s.status);
  return useQuery({
    queryKey: [...qk.session(id), status],
    queryFn: async () => (await scheduleDetail(id)).data,
  });
};

export const useMyBookings = (scope: 'upcoming' | 'past') =>
  useQuery({
    queryKey: qk.bookings(scope),
    queryFn: async () => (await bookingsMine({ scope, limit: 50 })).data,
    enabled: signedIn(),
  });

export const useMyWaitlist = () =>
  useQuery({
    queryKey: qk.waitlist,
    queryFn: async () => (await waitlistMine()).data,
    enabled: signedIn(),
  });

export const useMyMemberships = () =>
  useQuery({
    queryKey: qk.memberships,
    queryFn: async () => (await membershipsMine()).data,
    enabled: signedIn(),
  });

export const useMembershipHistory = (id: string) =>
  useQuery({
    queryKey: qk.history(id),
    queryFn: async () => (await membershipsHistory(id)).data,
  });

export const useCatalog = () =>
  useQuery({
    queryKey: qk.catalog,
    queryFn: async () => (await membershipsCatalog()).data,
    staleTime: HOUR,
  });

export const useStats = () =>
  useQuery({
    queryKey: qk.stats,
    queryFn: async () => (await clientsStats()).data,
    enabled: signedIn(),
  });

export const useNotifications = () =>
  useQuery({
    queryKey: qk.notifications,
    queryFn: async () => (await notificationsList()).data,
    enabled: signedIn(),
    staleTime: 0,
  });

/** The number on the bell; checked once a minute while Home is open. */
export const useUnreadCount = () =>
  useQuery({
    queryKey: qk.unread,
    queryFn: async () => (await notificationsUnread()).data.count,
    enabled: signedIn(),
    refetchInterval: 60_000,
  });

export function useReadAll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await notificationsReadAll();
    },
    onSuccess: () => qc.setQueryData(qk.unread, 0),
  });
}

/** Everything a booking change touches: seats, my lists, balances. */
function useInvalidateBookings() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.sessionsAll }),
      qc.invalidateQueries({ queryKey: qk.sessionAll }),
      qc.invalidateQueries({ queryKey: ['me'] }),
    ]);
}

export function useBook() {
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: async (sessionId: string) => (await bookingsBook({ sessionId })).data,
    onSettled: invalidate,
  });
}

/** Cancels optimistically: the booking leaves «upcoming» at once and comes back on failure. */
export function useCancelBooking() {
  const qc = useQueryClient();
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: async (v: { bookingId: string; confirmLate?: boolean }) =>
      (await bookingsCancel(v.bookingId, { confirmLate: v.confirmLate })).data,
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: qk.bookings('upcoming') });
      const prev = qc.getQueryData<Booking[]>(qk.bookings('upcoming'));
      if (prev)
        qc.setQueryData(
          qk.bookings('upcoming'),
          prev.filter((b) => b.id !== v.bookingId),
        );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.bookings('upcoming'), ctx.prev);
    },
    onSettled: invalidate,
  });
}

export function useJoinWaitlist() {
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: async (sessionId: string) => (await waitlistJoin(sessionId)).data,
    onSettled: invalidate,
  });
}

export function useLeaveWaitlist() {
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: async (entryId: string) => {
      await waitlistLeave(entryId);
    },
    onSettled: invalidate,
  });
}

export function useAcceptOffer() {
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: async (entryId: string) => (await waitlistAccept(entryId)).data,
    onSettled: invalidate,
  });
}

export function useFreeze() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; days: number }) =>
      (await membershipsFreeze(v.id, { days: v.days })).data,
    onSettled: () => qc.invalidateQueries({ queryKey: qk.memberships }),
  });
}

export function useUnfreeze() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await membershipsUnfreeze(id)).data,
    onSettled: () => qc.invalidateQueries({ queryKey: qk.memberships }),
  });
}

export function useScan() {
  const invalidate = useInvalidateBookings();
  return useMutation({
    mutationFn: async (body: CheckinScan) => (await checkinsScan(body)).data,
    onSuccess: invalidate,
  });
}

export function useUpdateMe() {
  return useMutation({
    mutationFn: async (patch: UpdateMe): Promise<Me> => (await authUpdateMe(patch)).data,
    onSuccess: (me) => auth.setUser(me),
  });
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await clientsRemove();
    },
    onSuccess: async () => {
      await auth.clear();
      qc.clear();
    },
  });
}

// ---------- payments ----------

export const useMyOrders = () =>
  useQuery({
    queryKey: qk.orders,
    queryFn: async () => (await ordersMine()).data,
    enabled: signedIn(),
  });

/**
 * One order, polled every 3 s while it waits for payment and refetched when the client comes
 * back from Kaspi (AppState «active»).
 */
export function useOrder(id: string | undefined) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: qk.order(id ?? ''),
    queryFn: async () => (await ordersGet(id!)).data,
    enabled: !!id && signedIn(),
    staleTime: 0,
    refetchInterval: (q) => (shouldPoll(q.state.data) ? POLL_MS : false),
  });
  const { refetch } = query;
  useEffect(() => {
    if (!id) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refetch();
    });
    return () => sub.remove();
  }, [id, refetch]);
  const status = query.data?.status;
  useEffect(() => {
    // paid or refunded: balances and history changed
    if (status === 'paid' || status === 'refunded')
      void qc.invalidateQueries({ queryKey: ['me'], refetchType: 'all' });
  }, [status, qc]);
  return query;
}

/** «Оплатить в Kaspi»: one Idempotency-Key per checkout, so a retry returns the same order. */
export function useCreateOrder(idempotencyKey: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (typeId: string) =>
      (await ordersCreate({ typeId }, { headers: { 'Idempotency-Key': idempotencyKey } })).data,
    onSuccess: (o) => {
      qc.setQueryData(qk.order(o.id), o);
      void qc.invalidateQueries({ queryKey: qk.orders, exact: true });
    },
  });
}

export function useCancelOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await ordersCancel(id)).data,
    onSuccess: (o) => qc.setQueryData(qk.order(o.id), o),
  });
}
