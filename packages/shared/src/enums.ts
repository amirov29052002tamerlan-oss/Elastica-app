// Values mirror the Prisma enums in apps/api/prisma/schema.prisma.
// A test in apps/api checks that the two stay in sync.

export const ROLES = ['client', 'trainer', 'admin', 'owner'] as const;
export type Role = (typeof ROLES)[number];

export const LOCALES = ['ru', 'kk'] as const;
export type Locale = (typeof LOCALES)[number];

export const SESSION_STATUSES = ['scheduled', 'cancelled', 'completed'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const BOOKING_STATUSES = [
  'booked',
  'attended',
  'cancelled',
  'late_cancel',
  'no_show',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Statuses that occupy a seat: capacity - count(these) = free seats. */
export const SEAT_TAKING_STATUSES = [
  'booked',
  'attended',
] as const satisfies readonly BookingStatus[];

export const BOOKING_SOURCES = ['app', 'admin', 'altegio', 'waitlist'] as const;
export type BookingSource = (typeof BOOKING_SOURCES)[number];

export const WAITLIST_STATUSES = [
  'waiting',
  'offered',
  'accepted',
  'expired',
  'cancelled',
] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export const ACTIVATION_MODES = ['on_purchase', 'on_first_visit'] as const;
export type ActivationMode = (typeof ACTIVATION_MODES)[number];

export const MEMBERSHIP_STATUSES = [
  'pending_activation',
  'active',
  'frozen',
  'expired',
  'cancelled',
] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const LEDGER_OPS = [
  'purchase',
  'reserve',
  'release',
  'debit',
  'refund',
  'expire',
  'manual_adjust',
  'freeze',
  'unfreeze',
  'activate',
  'extend',
  'cancel',
] as const;
export type LedgerOp = (typeof LEDGER_OPS)[number];

export const ORDER_STATUSES = ['pending', 'paid', 'expired', 'failed', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_PROVIDERS = [
  'mock',
  'kaspi_direct',
  'kaspi_integrator',
  'kaspi_manual',
  'kaspi_qr_pos',
  'cash',
  'card_pos',
] as const;
export type PaymentProviderKind = (typeof PAYMENT_PROVIDERS)[number];

export const CHECKIN_METHODS = ['qr', 'manual', 'qr_staff_scan'] as const;
export type CheckinMethod = (typeof CHECKIN_METHODS)[number];

export const PLATFORMS = ['ios', 'android', 'web'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'sending', 'sent', 'cancelled'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_RECIPIENT_STATUSES = ['pending', 'sent', 'skipped'] as const;
export type CampaignRecipientStatus = (typeof CAMPAIGN_RECIPIENT_STATUSES)[number];

export const ALTEGIO_MODES = ['import', 'mirror', 'off'] as const;
export type AltegioMode = (typeof ALTEGIO_MODES)[number];

export const ALTEGIO_TASK_STATUSES = [
  'pending',
  'processing',
  'sent',
  'skipped',
  'failed',
] as const;
export type AltegioTaskStatus = (typeof ALTEGIO_TASK_STATUSES)[number];

export const ALTEGIO_RUN_KINDS = ['import', 'reconcile'] as const;
export type AltegioRunKind = (typeof ALTEGIO_RUN_KINDS)[number];

export const ALTEGIO_RUN_STATUSES = ['running', 'done', 'failed'] as const;
export type AltegioRunStatus = (typeof ALTEGIO_RUN_STATUSES)[number];
