// Single error contract for the API: { code, message, details }.
// Clients translate `code` via i18n key `errors.<CODE>`; `message` is for logs/devs.

export const ERROR_CODES = [
  // generic
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'IDEMPOTENCY_CONFLICT',
  'INTERNAL',
  // auth
  'OTP_INVALID',
  'OTP_EXPIRED',
  'OTP_TOO_MANY_ATTEMPTS',
  'SMS_UNAVAILABLE',
  'ACCOUNT_BLOCKED',
  'PROFILE_INCOMPLETE',
  // booking
  'SESSION_CANCELLED',
  'BOOKING_CLOSED',
  'NO_SEATS',
  'ALREADY_BOOKED',
  'TOO_MANY_ACTIVE_BOOKINGS',
  'NO_MEMBERSHIP',
  'MEMBERSHIP_LIMIT_REACHED',
  'LATE_CANCEL_CONFIRM_REQUIRED',
  'BOOKING_NOT_CANCELLABLE',
  // waitlist
  'WAITLIST_DISABLED',
  'SEATS_AVAILABLE',
  'ALREADY_IN_WAITLIST',
  'OFFER_EXPIRED',
  // schedule
  'SCHEDULE_CONFLICT',
  'CAPACITY_BELOW_BOOKED',
  // staff
  'PHONE_TAKEN',
  'LAST_OWNER',
  'MERGE_NOT_ALLOWED',
  'IN_USE',
  'UPLOAD_UNAVAILABLE',
  // memberships
  'MEMBERSHIP_INVALID',
  'FREEZE_LIMIT_EXCEEDED',
  'FREEZE_NOT_ALLOWED',
  'FREEZE_HAS_BOOKINGS',
  // check-in
  'QR_INVALID',
  'QR_EXPIRED',
  'NO_BOOKING',
  'ALREADY_CHECKED_IN',
  'OUT_OF_GEOFENCE',
  'CHECKIN_TOO_EARLY',
  'CHECKIN_CLOSED',
  'MEMBERSHIP_FROZEN',
  'MEMBERSHIP_EXPIRED',
  // kiosk
  'KIOSK_REVOKED',
  'PAIRING_CODE_INVALID',
  // payments
  'ORDER_EXPIRED',
  'PAYMENT_FAILED',
  'TYPE_NOT_ON_SALE',
  'TRIAL_ALREADY_USED',
  'ONLINE_SALE_DISABLED',
  'PAYMENT_PROVIDER_NOT_CONFIGURED',
  'ORDER_NOT_PAYABLE',
  'ORDER_NOT_REFUNDABLE',
  // altegio
  'ALTEGIO_NOT_CONFIGURED',
  'ALTEGIO_UNAVAILABLE',
  'ALTEGIO_RUN_IN_PROGRESS',
  'ALTEGIO_WRONG_MODE',
  // mailings
  'CAMPAIGN_LOCKED',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiError {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export function isApiError(value: unknown): value is ApiError {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    typeof (value as { code: unknown }).code === 'string' &&
    (ERROR_CODES as readonly string[]).includes((value as { code: string }).code)
  );
}
