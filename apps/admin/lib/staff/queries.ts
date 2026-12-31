'use client';

import {
  altegioAdminStatus,
  altegioAdminTasks,
  type AltegioAdminTasksParams,
  auditList,
  campaignsList,
  type AuditListParams,
  checkinsRoster,
  clientsAdminBookings,
  clientsAdminDetail,
  clientsAdminList,
  type ClientsAdminListParams,
  clientsAdminOrders,
  contentAdminBanners,
  contentAdminLegal,
  directoryListBranch,
  directoryListClassType,
  directoryListGoal,
  directoryListRoom,
  directoryListStaff,
  directoryListTrainer,
  kioskList,
  paymentsAdminDetail,
  paymentsAdminList,
  type PaymentsAdminListParams,
  paymentsAdminReviewCount,
  membershipsAdminTypes,
  membershipsHistory,
  scheduleAdminSessions,
  scheduleTemplates,
  settingsGet,
} from '@elastica/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { unwrap } from '@/lib/api';

// Query keys share prefixes so one invalidation refreshes everything a change touches.
export const qk = {
  sessions: ['admin', 'sessions'] as const,
  session: (id: string) => ['admin', 'sessions', id] as const,
  roster: (id: string) => ['admin', 'roster', id] as const,
  templates: ['admin', 'templates'] as const,
  clients: ['admin', 'clients'] as const,
  client: (id: string) => ['admin', 'clients', id] as const,
  types: ['admin', 'membership-types'] as const,
  classTypes: ['admin', 'class-types'] as const,
  goals: ['admin', 'goals'] as const,
  trainers: ['admin', 'trainers'] as const,
  rooms: ['admin', 'rooms'] as const,
  branches: ['admin', 'branches'] as const,
  altegio: ['admin', 'altegio'] as const,
  staff: ['admin', 'staff'] as const,
  banners: ['admin', 'banners'] as const,
  legal: ['admin', 'legal'] as const,
  settings: (branchId: string | null) => ['admin', 'settings', branchId ?? 'global'] as const,
  audit: ['admin', 'audit'] as const,
  kiosks: ['admin', 'kiosks'] as const,
  history: (id: string) => ['admin', 'history', id] as const,
  orders: ['admin', 'orders'] as const,
  campaigns: ['admin', 'campaigns'] as const,
  reports: ['admin', 'reports'] as const,
  order: (id: string) => ['admin', 'orders', id] as const,
};

const DIR = 5 * 60_000;

export const useSessions = (
  p: { from: string; to: string; branchId?: string },
  opts: { refetchInterval?: number } = {},
) =>
  useQuery({
    queryKey: [...qk.sessions, p],
    queryFn: () => unwrap(scheduleAdminSessions(p)),
    placeholderData: keepPreviousData,
    ...opts,
  });

export const useRoster = (id: string) =>
  useQuery({ queryKey: qk.roster(id), queryFn: () => unwrap(checkinsRoster(id)) });

export const useTemplates = () =>
  useQuery({ queryKey: qk.templates, queryFn: () => unwrap(scheduleTemplates()) });

export const useClients = (p: ClientsAdminListParams) =>
  useQuery({
    queryKey: [...qk.clients, p],
    queryFn: () => unwrap(clientsAdminList(p)),
    placeholderData: keepPreviousData,
  });

export const useClient = (id: string) =>
  useQuery({ queryKey: qk.client(id), queryFn: () => unwrap(clientsAdminDetail(id)) });
export const useClientBookings = (id: string) =>
  useQuery({
    queryKey: [...qk.client(id), 'bookings'],
    queryFn: () => unwrap(clientsAdminBookings(id)),
  });
export const useClientOrders = (id: string) =>
  useQuery({
    queryKey: [...qk.client(id), 'orders'],
    queryFn: () => unwrap(clientsAdminOrders(id)),
  });
export const useHistory = (membershipId: string | null) =>
  useQuery({
    queryKey: qk.history(membershipId ?? ''),
    queryFn: () => unwrap(membershipsHistory(membershipId!)),
    enabled: !!membershipId,
  });

export const useTypes = () =>
  useQuery({ queryKey: qk.types, queryFn: () => unwrap(membershipsAdminTypes()), staleTime: DIR });
export const useClassTypes = () =>
  useQuery({
    queryKey: qk.classTypes,
    queryFn: () => unwrap(directoryListClassType()),
    staleTime: DIR,
  });
export const useGoals = () =>
  useQuery({ queryKey: qk.goals, queryFn: () => unwrap(directoryListGoal()), staleTime: DIR });
export const useTrainers = (enabled = true) =>
  useQuery({
    queryKey: qk.trainers,
    queryFn: () => unwrap(directoryListTrainer()),
    staleTime: DIR,
    enabled,
  });
export const useRooms = (branchId?: string) =>
  useQuery({
    queryKey: [...qk.rooms, branchId ?? 'all'],
    queryFn: () => unwrap(directoryListRoom(branchId ? { branchId } : undefined)),
    staleTime: DIR,
  });
export const useBranches = () =>
  useQuery({ queryKey: qk.branches, queryFn: () => unwrap(directoryListBranch()), staleTime: DIR });
export const useStaffList = () =>
  useQuery({ queryKey: qk.staff, queryFn: () => unwrap(directoryListStaff()) });
export const useBanners = () =>
  useQuery({ queryKey: qk.banners, queryFn: () => unwrap(contentAdminBanners()) });
export const useLegal = () =>
  useQuery({ queryKey: qk.legal, queryFn: () => unwrap(contentAdminLegal()) });
export const useSettings = (branchId: string | null) =>
  useQuery({
    queryKey: qk.settings(branchId),
    queryFn: () => unwrap(settingsGet(branchId ? { branchId } : undefined)),
  });
export const useAudit = (p: AuditListParams) =>
  useQuery({
    queryKey: [...qk.audit, p],
    queryFn: () => unwrap(auditList(p)),
    placeholderData: keepPreviousData,
  });
export const useKiosks = (branchId?: string) =>
  useQuery({
    queryKey: [...qk.kiosks, branchId ?? 'all'],
    queryFn: () => unwrap(kioskList(branchId ? { branchId } : undefined)),
  });

export const useOrders = (p: PaymentsAdminListParams) =>
  useQuery({
    queryKey: [...qk.orders, 'list', p],
    queryFn: () => unwrap(paymentsAdminList(p)),
    placeholderData: keepPreviousData,
  });
export const useOrder = (id: string | null) =>
  useQuery({
    queryKey: qk.order(id ?? ''),
    queryFn: () => unwrap(paymentsAdminDetail(id!)),
    enabled: !!id,
  });
/** Badge in the menu: orders waiting for a person. */
export const useReviewCount = (enabled: boolean) =>
  useQuery({
    queryKey: [...qk.orders, 'review-count'],
    queryFn: () => unwrap(paymentsAdminReviewCount()),
    enabled,
    refetchInterval: 60_000,
  });

/** «Altegio»: state of the integration; polled while an import or a reconciliation runs. */
export const useAltegioStatus = () =>
  useQuery({
    queryKey: qk.altegio,
    queryFn: () => unwrap(altegioAdminStatus()),
    refetchInterval: (q) => (q.state.data?.running ? 2000 : false),
  });
export const useAltegioTasks = (p: AltegioAdminTasksParams) =>
  useQuery({
    queryKey: [...qk.altegio, 'tasks', p],
    queryFn: () => unwrap(altegioAdminTasks(p)),
    placeholderData: keepPreviousData,
  });

/** Mailings; polled while one is on its way. */
export const useCampaigns = () =>
  useQuery({
    queryKey: qk.campaigns,
    queryFn: () => unwrap(campaignsList()),
    refetchInterval: (q) =>
      q.state.data?.some((c) => c.status === 'sending' || c.status === 'scheduled') ? 5000 : false,
  });
