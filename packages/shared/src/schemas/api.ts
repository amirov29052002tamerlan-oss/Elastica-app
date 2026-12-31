import { z } from 'zod';
import {
  BOOKING_SOURCES,
  BOOKING_STATUSES,
  LEDGER_OPS,
  MEMBERSHIP_STATUSES,
  PLATFORMS,
  ROLES,
  SESSION_STATUSES,
  WAITLIST_STATUSES,
} from '../enums.js';
import { localeSchema, phoneSchema, uuidSchema } from './common.js';

// Request and response shapes of the REST API. The API validates requests with these schemas
// and documents responses with them in OpenAPI; the generated client (packages/api-client) is
// built from that document.

const isoDateTime = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();

// ---------- auth ----------

export const otpRequestSchema = z.object({ phone: phoneSchema }).meta({ id: 'OtpRequest' });
export type OtpRequest = z.infer<typeof otpRequestSchema>;

export const otpRequestResultSchema = z
  .object({
    resendAfterSec: z.number().int(),
    expiresInSec: z.number().int(),
  })
  .meta({ id: 'OtpRequestResult' });

/** Account deletion from the web page, without the app (Google Play requires one). */
export const deleteAccountByCodeSchema = z
  .object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/) })
  .meta({ id: 'DeleteAccountByCode' });
export type DeleteAccountByCode = z.infer<typeof deleteAccountByCodeSchema>;

export const otpVerifySchema = z
  .object({
    phone: phoneSchema,
    code: z.string().regex(/^\d{6}$/),
  })
  .meta({ id: 'OtpVerify' });
export type OtpVerify = z.infer<typeof otpVerifySchema>;

export const refreshSchema = z
  .object({ refreshToken: z.string().min(20).max(200) })
  .meta({ id: 'RefreshRequest' });

export const goalSchema = z
  .object({
    id: uuidSchema,
    code: z.string(),
    nameRu: z.string(),
    nameKk: z.string(),
  })
  .meta({ id: 'Goal' });

export const meSchema = z
  .object({
    id: uuidSchema,
    phone: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    birthDate: isoDate.nullable(),
    locale: localeSchema,
    roles: z.array(z.enum(ROLES)),
    goals: z.array(z.string()),
    consentPdAt: isoDateTime.nullable(),
    consentPdVersion: z.string().nullable(),
    rulesAcceptedAt: isoDateTime.nullable(),
    /** News and offers: true/false once the client answered, null when never asked. */
    marketingConsent: z.boolean().nullable(),
    /** false until name and personal-data consent are given (first login). */
    profileComplete: z.boolean(),
  })
  .meta({ id: 'Me' });
export type Me = z.infer<typeof meSchema>;

export const authTokensSchema = z
  .object({
    accessToken: z.string(),
    refreshToken: z.string(),
    accessExpiresInSec: z.number().int(),
    user: meSchema,
  })
  .meta({ id: 'AuthTokens' });
export type AuthTokens = z.infer<typeof authTokensSchema>;

const nameSchema = z.string().trim().min(1).max(80);

export const updateMeSchema = z
  .object({
    firstName: nameSchema,
    lastName: nameSchema,
    birthDate: isoDate.nullable(),
    locale: localeSchema,
    /** Goal codes, replaces the current set. */
    goals: z.array(z.string().max(40)).max(20),
    /** Version of the personal-data consent text the client accepted. */
    consentPdVersion: z.string().min(1).max(40),
    rulesVersion: z.string().min(1).max(40),
    /** News and offers by push: opt-in, withdrawn at any time. */
    marketingConsent: z.boolean(),
  })
  .partial()
  .strict()
  .meta({ id: 'UpdateMe' });
export type UpdateMe = z.infer<typeof updateMeSchema>;

export const pushTokenSchema = z
  .object({
    token: z.string().min(10).max(300),
    platform: z.enum(PLATFORMS),
  })
  .meta({ id: 'PushTokenRequest' });

// ---------- schedule ----------

export const DAYPARTS = ['morning', 'day', 'evening'] as const;
export type Daypart = (typeof DAYPARTS)[number];

const csvUuids = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(uuidSchema));

export const sessionListQuerySchema = z.object({
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  branchId: uuidSchema.optional(),
  classTypeIds: csvUuids.optional(),
  trainerIds: csvUuids.optional(),
  daypart: z.enum(DAYPARTS).optional(),
  onlyFree: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type SessionListQuery = z.infer<typeof sessionListQuerySchema>;

export const sessionSchema = z
  .object({
    id: uuidSchema,
    branchId: uuidSchema,
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    durationMin: z.number().int(),
    capacity: z.number().int(),
    booked: z.number().int(),
    free: z.number().int(),
    waitlist: z.number().int(),
    level: z.string().nullable(),
    status: z.enum(SESSION_STATUSES),
    classType: z.object({
      id: uuidSchema,
      nameRu: z.string(),
      nameKk: z.string(),
      color: z.string(),
      imageUrl: z.string().nullable(),
      /** Goal codes this class type serves: the app shows «Подходит вам» on a match. */
      goals: z.array(z.string()),
    }),
    trainer: z.object({
      id: uuidSchema,
      firstName: z.string().nullable(),
      lastName: z.string().nullable(),
      photoUrl: z.string().nullable(),
    }),
    room: z.object({ id: uuidSchema, name: z.string() }),
    /** The caller's active booking on this session, if signed in. */
    myBookingId: uuidSchema.nullable(),
  })
  .meta({ id: 'Session' });
export type SessionDto = z.infer<typeof sessionSchema>;

export const sessionDetailSchema = sessionSchema
  .extend({
    classType: sessionSchema.shape.classType.extend({
      descriptionRu: z.string().nullable(),
      descriptionKk: z.string().nullable(),
      whatToBringRu: z.string().nullable(),
      whatToBringKk: z.string().nullable(),
    }),
    trainer: sessionSchema.shape.trainer.extend({
      bioRu: z.string().nullable(),
      bioKk: z.string().nullable(),
    }),
    freeCancelHours: z.number(),
    /** Which membership a booking would use now; null if none fits (show "buy"). */
    membershipToUse: z
      .object({
        id: uuidSchema,
        nameRu: z.string(),
        nameKk: z.string(),
        visitsLeft: z.number().int().nullable(),
      })
      .nullable(),
    myWaitlistEntryId: uuidSchema.nullable(),
  })
  .meta({ id: 'SessionDetail' });
export type SessionDetailDto = z.infer<typeof sessionDetailSchema>;

export const createSessionSchema = z
  .object({
    classTypeId: uuidSchema,
    trainerId: uuidSchema,
    roomId: uuidSchema,
    startsAt: isoDateTime,
    durationMin: z.number().int().min(10).max(600),
    capacity: z.number().int().min(1).max(500).optional(),
    level: z.string().max(40).nullable().optional(),
  })
  .meta({ id: 'CreateSession' });
export type CreateSession = z.infer<typeof createSessionSchema>;

export const updateSessionSchema = z
  .object({
    trainerId: uuidSchema,
    roomId: uuidSchema,
    startsAt: isoDateTime,
    durationMin: z.number().int().min(10).max(600),
    capacity: z.number().int().min(1).max(500),
    level: z.string().max(40).nullable(),
  })
  .partial()
  .strict()
  .meta({ id: 'UpdateSession' });
export type UpdateSession = z.infer<typeof updateSessionSchema>;

export const cancelSessionSchema = z
  .object({ reason: z.string().trim().min(1).max(500) })
  .meta({ id: 'CancelSession' });

const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const createTemplateSchema = z
  .object({
    classTypeId: uuidSchema,
    trainerId: uuidSchema,
    roomId: uuidSchema,
    weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    startTime: hhmmSchema,
    durationMin: z.number().int().min(10).max(600),
    capacity: z.number().int().min(1).max(500).optional(),
    level: z.string().max(40).nullable().optional(),
    validFrom: isoDate,
    validTo: isoDate.nullable().optional(),
  })
  .meta({ id: 'CreateTemplate' });
export type CreateTemplate = z.infer<typeof createTemplateSchema>;

export const templateSchema = z
  .object({
    id: uuidSchema,
    classTypeId: uuidSchema,
    trainerId: uuidSchema,
    roomId: uuidSchema,
    weekday: z.number().int(),
    startTime: z.string(),
    durationMin: z.number().int(),
    capacity: z.number().int(),
    level: z.string().nullable(),
    validFrom: isoDate,
    validTo: isoDate.nullable(),
  })
  .meta({ id: 'ScheduleTemplate' });

export const updateTemplateSchema = z
  .object({ validTo: isoDate.nullable(), capacity: z.number().int().min(1).max(500) })
  .partial()
  .strict()
  .meta({ id: 'UpdateTemplate' });

// ---------- bookings ----------

export const createBookingSchema = z
  .object({
    sessionId: uuidSchema,
    /** Staff only: book on behalf of a client. */
    userId: uuidSchema.optional(),
  })
  .meta({ id: 'CreateBooking' });
export type CreateBooking = z.infer<typeof createBookingSchema>;

export const cancelBookingSchema = z
  .object({
    /** Client confirms a late cancellation that burns the visit. */
    confirmLate: z.boolean().optional(),
    reason: z.string().max(500).optional(),
    /** Staff only: count the cancellation as late (burn the visit). Default: free. */
    asLate: z.boolean().optional(),
  })
  .meta({ id: 'CancelBooking' });
export type CancelBooking = z.infer<typeof cancelBookingSchema>;

export const bookingSchema = z
  .object({
    id: uuidSchema,
    sessionId: uuidSchema,
    userId: uuidSchema,
    membershipId: uuidSchema.nullable(),
    status: z.enum(BOOKING_STATUSES),
    source: z.enum(BOOKING_SOURCES),
    cancelledAt: isoDateTime.nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'Booking' });
export type BookingDto = z.infer<typeof bookingSchema>;

export const myBookingSchema = bookingSchema
  .extend({ session: sessionSchema })
  .meta({ id: 'MyBooking' });

export const myBookingsQuerySchema = z.object({
  scope: z.enum(['upcoming', 'past']).default('upcoming'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// ---------- waitlist ----------

export const waitlistEntrySchema = z
  .object({
    id: uuidSchema,
    sessionId: uuidSchema,
    status: z.enum(WAITLIST_STATUSES),
    position: z.number().int().nullable(),
    offeredUntil: isoDateTime.nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'WaitlistEntry' });
export type WaitlistEntryDto = z.infer<typeof waitlistEntrySchema>;

export const myWaitlistEntrySchema = waitlistEntrySchema
  .extend({ session: sessionSchema })
  .meta({ id: 'MyWaitlistEntry' });

// ---------- memberships ----------

export const membershipTypeSchema = z
  .object({
    id: uuidSchema,
    nameRu: z.string(),
    nameKk: z.string(),
    descriptionRu: z.string().nullable(),
    descriptionKk: z.string().nullable(),
    visitsCount: z.number().int().nullable(),
    validityDays: z.number().int(),
    priceKzt: z.number().int(),
    pricePerVisitKzt: z.number().int().nullable(),
    freezeDaysAllowed: z.number().int(),
    activation: z.enum(['on_purchase', 'on_first_visit']),
    isTrial: z.boolean(),
    badge: z.string().nullable(),
    classTypeIds: z.array(uuidSchema),
  })
  .meta({ id: 'MembershipType' });

export const membershipSchema = z
  .object({
    id: uuidSchema,
    typeId: uuidSchema,
    nameRu: z.string(),
    nameKk: z.string(),
    visitsTotal: z.number().int().nullable(),
    visitsLeft: z.number().int().nullable(),
    reserved: z.number().int(),
    /** Visits that can still be booked: visitsLeft - reserved (null = unlimited). */
    available: z.number().int().nullable(),
    startsAt: isoDateTime.nullable(),
    expiresAt: isoDateTime.nullable(),
    status: z.enum(MEMBERSHIP_STATUSES),
    frozenFrom: isoDateTime.nullable(),
    frozenUntil: isoDateTime.nullable(),
    freezeDaysUsed: z.number().int(),
    freezeDaysAllowed: z.number().int(),
    classTypeIds: z.array(uuidSchema),
  })
  .meta({ id: 'Membership' });
export type MembershipDto = z.infer<typeof membershipSchema>;

export const ledgerEntrySchema = z
  .object({
    id: uuidSchema,
    op: z.enum(LEDGER_OPS),
    deltaVisits: z.number().int(),
    deltaReserved: z.number().int(),
    deltaDays: z.number().int(),
    bookingId: uuidSchema.nullable(),
    comment: z.string().nullable(),
    createdAt: isoDateTime,
    session: z
      .object({ startsAt: isoDateTime, classTypeNameRu: z.string(), classTypeNameKk: z.string() })
      .nullable(),
  })
  .meta({ id: 'LedgerEntry' });

export const freezeSchema = z
  .object({ days: z.number().int().min(1).max(365) })
  .meta({ id: 'FreezeRequest' });

export const manualAdjustSchema = z
  .object({
    deltaVisits: z
      .number()
      .int()
      .refine((v) => v !== 0, 'Must not be 0'),
    comment: z.string().trim().min(3).max(500),
  })
  .meta({ id: 'ManualAdjust' });

export const issueMembershipSchema = z
  .object({
    userId: uuidSchema,
    typeId: uuidSchema,
    comment: z.string().max(500).optional(),
  })
  .meta({ id: 'IssueMembership' });

// ---------- settings, notifications ----------

export const settingsPatchSchema = z.record(z.string(), z.unknown());

export const notificationSchema = z
  .object({
    id: uuidSchema,
    type: z.string(),
    title: z.string(),
    body: z.string(),
    data: z.record(z.string(), z.unknown()).nullable(),
    sentAt: isoDateTime.nullable(),
    readAt: isoDateTime.nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'Notification' });

export const unreadCountSchema = z
  .object({ count: z.number().int() })
  .meta({ id: 'UnreadNotifications' });

// ---------- app (stage 3): public config, content, catalogs, client stats ----------

export const LEGAL_KINDS = ['pd_consent', 'studio_rules', 'privacy', 'offer'] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];

export const studioContactsSchema = z
  .object({
    phone: z.string().nullable(),
    whatsapp: z.string().nullable(),
    instagram: z.string().nullable(),
    twoGisUrl: z.string().nullable(),
  })
  .meta({ id: 'StudioContacts' });

export const appBranchSchema = z
  .object({
    id: uuidSchema,
    name: z.string(),
    address: z.string().nullable(),
    timezone: z.string(),
    lat: z.number().nullable(),
    lng: z.number().nullable(),
  })
  .meta({ id: 'AppBranch' });

/** The part of the settings the client app needs. Everything else stays staff-only. */
export const appConfigSchema = z
  .object({
    timezone: z.string(),
    bookingWindowDays: z.number().int(),
    bookingCloseMinutes: z.number().int(),
    freeCancelHours: z.number(),
    lateCancelBurns: z.boolean(),
    checkinOpenMin: z.number().int(),
    checkinCloseMin: z.number().int(),
    checkinMode: z.enum(['kiosk_qr', 'client_qr']),
    geoCheckEnabled: z.boolean(),
    waitlistEnabled: z.boolean(),
    paymentProvider: z.string(),
    /** Buying in the app is on; off = «contact the studio». */
    onlineSaleEnabled: z.boolean(),
    /** Manual Kaspi mode: the studio confirms each payment by hand. */
    paymentManual: z.boolean(),
    contacts: studioContactsSchema,
    /** Versions below this one must update; null = no limit. */
    minAppVersion: z.string().nullable(),
    appStoreUrl: z.string().nullable(),
    googlePlayUrl: z.string().nullable(),
    branches: z.array(appBranchSchema),
    /** Current published version of each legal text; consent stores the version. */
    legal: z.array(z.object({ kind: z.enum(LEGAL_KINDS), version: z.string() })),
  })
  .meta({ id: 'AppConfig' });
export type AppConfig = z.infer<typeof appConfigSchema>;

export const legalDocumentSchema = z
  .object({
    kind: z.enum(LEGAL_KINDS),
    version: z.string(),
    bodyRu: z.string(),
    bodyKk: z.string(),
    publishedAt: isoDateTime.nullable(),
  })
  .meta({ id: 'LegalDocument' });

export const bannerSchema = z
  .object({
    id: uuidSchema,
    titleRu: z.string(),
    titleKk: z.string(),
    imageUrl: z.string(),
    link: z.string().nullable(),
  })
  .meta({ id: 'Banner' });

export const classTypeSchema = z
  .object({
    id: uuidSchema,
    nameRu: z.string(),
    nameKk: z.string(),
    descriptionRu: z.string().nullable(),
    descriptionKk: z.string().nullable(),
    color: z.string(),
    imageUrl: z.string().nullable(),
    level: z.string().nullable(),
    goals: z.array(z.string()),
  })
  .meta({ id: 'ClassType' });

export const trainerSchema = z
  .object({
    id: uuidSchema,
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    photoUrl: z.string().nullable(),
    bioRu: z.string().nullable(),
    bioKk: z.string().nullable(),
    classTypeIds: z.array(uuidSchema),
  })
  .meta({ id: 'Trainer' });

export const visitStatsSchema = z
  .object({
    /** Visits in the current calendar month, studio time. */
    month: z.number().int(),
    total: z.number().int(),
    /** Weeks in a row (Mon-Sun, studio time) with at least one visit. */
    streakWeeks: z.number().int(),
    bestStreakWeeks: z.number().int(),
    favorites: z.array(
      z.object({
        classTypeId: uuidSchema,
        nameRu: z.string(),
        nameKk: z.string(),
        color: z.string(),
        count: z.number().int(),
      }),
    ),
  })
  .meta({ id: 'VisitStats' });
export type VisitStats = z.infer<typeof visitStatsSchema>;
