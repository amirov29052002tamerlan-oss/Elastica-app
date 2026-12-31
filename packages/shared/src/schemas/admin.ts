import { z } from 'zod';
import {
  ACTIVATION_MODES,
  BOOKING_SOURCES,
  BOOKING_STATUSES,
  type MEMBERSHIP_STATUSES,
  ORDER_STATUSES,
  PAYMENT_PROVIDERS,
  ROLES,
} from '../enums.js';
import { contentLinkSchema, phoneSchema, uuidSchema } from './common.js';
import { LEGAL_KINDS, membershipSchema, sessionSchema } from './api.js';

// Request and response shapes of the staff API (/admin/*): web admin and trainer cabinet.

const isoDateTime = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();
const name = z.string().trim().min(1).max(80);
const text = (max: number) => z.string().trim().max(max);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be #RRGGBB');
const reason = z.string().trim().min(3).max(500);

/** A page of a list with its total count. */
export const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), total: z.number().int() });

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

// ---------- schedule ----------

export const adminSessionsQuerySchema = z.object({
  from: isoDateTime,
  to: isoDateTime,
  branchId: uuidSchema.optional(),
  /** Trainers always get only their own sessions. */
  trainerId: uuidSchema.optional(),
});
export type AdminSessionsQuery = z.infer<typeof adminSessionsQuerySchema>;

export const adminSessionSchema = sessionSchema
  .extend({
    templateId: uuidSchema.nullable(),
    cancelReason: z.string().nullable(),
    attended: z.number().int(),
  })
  .meta({ id: 'AdminSession' });
export type AdminSessionDto = z.infer<typeof adminSessionSchema>;

export const templatePreviewSchema = z
  .object({
    /** Studio-local dates within the booking window a session would be created on. */
    dates: z.array(isoDate),
    conflicts: z.array(z.object({ date: isoDate, reason: z.enum(['room_busy', 'trainer_busy']) })),
  })
  .meta({ id: 'TemplatePreview' });
export type TemplatePreview = z.infer<typeof templatePreviewSchema>;

export const copyWeekSchema = z
  .object({
    branchId: uuidSchema,
    /** Monday of the source week (studio date). */
    fromWeek: isoDate,
    /** Monday of the target week. */
    toWeek: isoDate,
  })
  .meta({ id: 'CopyWeek' });
export type CopyWeek = z.infer<typeof copyWeekSchema>;

export const copyWeekResultSchema = z
  .object({ created: z.number().int(), skipped: z.number().int() })
  .meta({ id: 'CopyWeekResult' });

// ---------- clients ----------

export const clientListQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().max(80).optional(),
});
export type ClientListQuery = z.infer<typeof clientListQuerySchema>;

export const clientRowSchema = z
  .object({
    id: uuidSchema,
    phone: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    isBlocked: z.boolean(),
    roles: z.array(z.enum(ROLES)),
    activeMemberships: z.number().int(),
    lastVisitAt: isoDateTime.nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'ClientRow' });
export type ClientRow = z.infer<typeof clientRowSchema>;

export const clientPageSchema = page(clientRowSchema).meta({ id: 'ClientPage' });

export const createClientSchema = z
  .object({
    phone: phoneSchema,
    firstName: name,
    lastName: name,
    birthDate: isoDate.nullable().optional(),
  })
  .meta({ id: 'CreateClient' });
export type CreateClient = z.infer<typeof createClientSchema>;

export const updateClientSchema = z
  .object({
    phone: phoneSchema,
    firstName: name,
    lastName: name,
    birthDate: isoDate.nullable(),
    isBlocked: z.boolean(),
  })
  .partial()
  .strict()
  .meta({ id: 'UpdateClient' });
export type UpdateClient = z.infer<typeof updateClientSchema>;

export const clientNoteSchema = z
  .object({
    id: uuidSchema,
    body: z.string(),
    authorName: z.string().nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'ClientNote' });

export const createNoteSchema = z
  .object({ body: z.string().trim().min(1).max(2000) })
  .meta({ id: 'CreateNote' });

export const clientDetailSchema = z
  .object({
    id: uuidSchema,
    phone: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    birthDate: isoDate.nullable(),
    locale: z.enum(['ru', 'kk']),
    roles: z.array(z.enum(ROLES)),
    goals: z.array(z.string()),
    isBlocked: z.boolean(),
    deletedAt: isoDateTime.nullable(),
    mergedIntoId: uuidSchema.nullable(),
    consentPdAt: isoDateTime.nullable(),
    /** News and offers: her own answer in the app, null when never asked. */
    marketingConsent: z.boolean().nullable(),
    createdAt: isoDateTime,
    visitsTotal: z.number().int(),
    memberships: z.array(membershipSchema),
    notes: z.array(clientNoteSchema),
  })
  .meta({ id: 'ClientDetail' });
export type ClientDetail = z.infer<typeof clientDetailSchema>;

export const clientBookingSchema = z
  .object({
    id: uuidSchema,
    status: z.enum(BOOKING_STATUSES),
    source: z.enum(BOOKING_SOURCES),
    membershipName: z.string().nullable(),
    checkedInAt: isoDateTime.nullable(),
    cancelledAt: isoDateTime.nullable(),
    session: z.object({
      id: uuidSchema,
      startsAt: isoDateTime,
      classTypeNameRu: z.string(),
      trainerName: z.string(),
      status: z.string(),
    }),
  })
  .meta({ id: 'ClientBooking' });

export const orderSchema = z
  .object({
    id: uuidSchema,
    number: z.string(),
    membershipTypeName: z.string(),
    amountKzt: z.number().int(),
    status: z.enum(ORDER_STATUSES),
    provider: z.enum(PAYMENT_PROVIDERS),
    paidAt: isoDateTime.nullable(),
    soldByName: z.string().nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'Order' });
export type OrderDto = z.infer<typeof orderSchema>;

export const mergeClientsSchema = z
  .object({ duplicateId: uuidSchema, comment: reason })
  .meta({ id: 'MergeClients' });

export const mergeResultSchema = z
  .object({
    bookings: z.number().int(),
    memberships: z.number().int(),
    orders: z.number().int(),
    checkins: z.number().int(),
  })
  .meta({ id: 'MergeResult' });

// ---------- sales and memberships ----------

/** Ways to pay at the front desk. */
export const STUDIO_PAYMENT_METHODS = ['cash', 'kaspi_qr_pos', 'card_pos'] as const;
export type StudioPaymentMethod = (typeof STUDIO_PAYMENT_METHODS)[number];

export const studioSaleSchema = z
  .object({
    userId: uuidSchema,
    typeId: uuidSchema,
    method: z.enum(STUDIO_PAYMENT_METHODS),
    /** Branch where it is sold, for the sales report. */
    branchId: uuidSchema.optional(),
    comment: z.string().trim().max(500).optional(),
  })
  .meta({ id: 'StudioSale' });
export type StudioSale = z.infer<typeof studioSaleSchema>;

export const studioSaleResultSchema = z
  .object({ order: orderSchema, membership: membershipSchema })
  .meta({ id: 'StudioSaleResult' });

export const staffFreezeSchema = z
  .object({ days: z.number().int().min(1).max(365), comment: reason })
  .meta({ id: 'StaffFreeze' });

export const extendMembershipSchema = z
  .object({ days: z.number().int().min(1).max(365), comment: reason })
  .meta({ id: 'ExtendMembership' });

export const commentSchema = z.object({ comment: reason }).meta({ id: 'StaffComment' });

// ---------- catalog: membership types ----------

export const BADGES = ['best_value', 'hit'] as const;

const membershipTypeFields = {
  nameRu: name,
  nameKk: name,
  descriptionRu: text(2000).nullable(),
  descriptionKk: text(2000).nullable(),
  /** null = unlimited */
  visitsCount: z.number().int().min(1).max(1000).nullable(),
  validityDays: z.number().int().min(1).max(3650),
  priceKzt: z.number().int().min(0).max(100_000_000),
  maxPerDay: z.number().int().min(1).max(20).nullable(),
  maxPerWeek: z.number().int().min(1).max(100).nullable(),
  freezeDaysAllowed: z.number().int().min(0).max(365),
  activation: z.enum(ACTIVATION_MODES),
  isOnlineSale: z.boolean(),
  /** Manual Kaspi mode: Kaspi Pay link with this type's price (settings.kaspi_manual_url otherwise). */
  kaspiPayUrl: z.string().trim().url().max(500).nullable().optional(),
  isTrial: z.boolean(),
  badge: z.enum(BADGES).nullable(),
  classTypeIds: z.array(uuidSchema).min(1),
};

export const membershipTypeInputSchema = z
  .object(membershipTypeFields)
  .meta({ id: 'MembershipTypeInput' });
export type MembershipTypeInput = z.infer<typeof membershipTypeInputSchema>;

export const membershipTypePatchSchema = z
  .object({ ...membershipTypeFields, isArchived: z.boolean() })
  .partial()
  .strict()
  .meta({ id: 'MembershipTypePatch' });
export type MembershipTypePatch = z.infer<typeof membershipTypePatchSchema>;

export const adminMembershipTypeSchema = z
  .object({
    id: uuidSchema,
    ...membershipTypeFields,
    badge: z.string().nullable(),
    classTypeIds: z.array(uuidSchema),
    sort: z.number().int(),
    isArchived: z.boolean(),
    pricePerVisitKzt: z.number().int().nullable(),
    soldCount: z.number().int(),
  })
  .meta({ id: 'AdminMembershipType' });
export type AdminMembershipType = z.infer<typeof adminMembershipTypeSchema>;

export const reorderSchema = z
  .object({ ids: z.array(uuidSchema).min(1).max(500) })
  .meta({ id: 'Reorder' });

// ---------- directories ----------

const classTypeFields = {
  nameRu: name,
  nameKk: name,
  descriptionRu: text(2000).nullable(),
  descriptionKk: text(2000).nullable(),
  whatToBringRu: text(1000).nullable(),
  whatToBringKk: text(1000).nullable(),
  color: hexColor,
  imageUrl: z.string().url().max(500).nullable(),
  level: text(40).nullable(),
  goalIds: z.array(uuidSchema),
};
export const classTypeInputSchema = z.object(classTypeFields).meta({ id: 'ClassTypeInput' });
export const classTypePatchSchema = z
  .object({ ...classTypeFields, isArchived: z.boolean() })
  .partial()
  .strict()
  .meta({ id: 'ClassTypePatch' });
export const adminClassTypeSchema = z
  .object({ id: uuidSchema, ...classTypeFields, isArchived: z.boolean() })
  .meta({ id: 'AdminClassType' });
export type AdminClassType = z.infer<typeof adminClassTypeSchema>;

const goalFields = {
  code: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, 'Latin lowercase, digits, underscore'),
  nameRu: name,
  nameKk: name,
  sort: z.number().int().min(0).max(1000),
  isActive: z.boolean(),
};
export const goalInputSchema = z.object(goalFields).meta({ id: 'GoalInput' });
export const goalPatchSchema = z.object(goalFields).partial().strict().meta({ id: 'GoalPatch' });
export const adminGoalSchema = z
  .object({ id: uuidSchema, ...goalFields })
  .meta({ id: 'AdminGoal' });
export type AdminGoal = z.infer<typeof adminGoalSchema>;

const trainerFields = {
  bioRu: text(2000).nullable(),
  bioKk: text(2000).nullable(),
  photoUrl: z.string().url().max(500).nullable(),
  classTypeIds: z.array(uuidSchema),
  isActive: z.boolean(),
};
export const trainerInputSchema = z
  .object({
    /** An existing user or a new one by phone. */
    phone: phoneSchema,
    firstName: name,
    lastName: name,
    ...trainerFields,
  })
  .meta({ id: 'TrainerInput' });
export const trainerPatchSchema = z
  .object({ firstName: name, lastName: name, ...trainerFields })
  .partial()
  .strict()
  .meta({ id: 'TrainerPatch' });
export const adminTrainerSchema = z
  .object({
    id: uuidSchema,
    userId: uuidSchema,
    phone: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    ...trainerFields,
  })
  .meta({ id: 'AdminTrainer' });
export type AdminTrainer = z.infer<typeof adminTrainerSchema>;

const roomFields = {
  branchId: uuidSchema,
  name,
  defaultCapacity: z.number().int().min(1).max(500),
  isActive: z.boolean(),
};
export const roomInputSchema = z.object(roomFields).meta({ id: 'RoomInput' });
export const roomPatchSchema = z
  .object({ name, defaultCapacity: roomFields.defaultCapacity, isActive: z.boolean() })
  .partial()
  .strict()
  .meta({ id: 'RoomPatch' });
export const adminRoomSchema = z
  .object({ id: uuidSchema, ...roomFields })
  .meta({ id: 'AdminRoom' });
export type AdminRoom = z.infer<typeof adminRoomSchema>;

const branchFields = {
  name,
  address: text(300).nullable(),
  timezone: z.string().min(3).max(60),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  isActive: z.boolean(),
};
/** Location id of the branch in Altegio (digits), set by the owner for the integration. */
const altegioLocationId = z
  .string()
  .trim()
  .regex(/^\d{1,12}$/)
  .nullable();
export const branchInputSchema = z
  .object({ ...branchFields, altegioLocationId: altegioLocationId.optional() })
  .meta({ id: 'BranchInput' });
export const branchPatchSchema = z
  .object({ ...branchFields, altegioLocationId })
  .partial()
  .strict()
  .meta({ id: 'BranchPatch' });
export const adminBranchSchema = z
  .object({ id: uuidSchema, ...branchFields, altegioLocationId })
  .meta({ id: 'AdminBranch' });
export type AdminBranch = z.infer<typeof adminBranchSchema>;

// ---------- staff ----------

export const STAFF_ROLE_VALUES = ['trainer', 'admin', 'owner'] as const;

export const staffMemberSchema = z
  .object({
    userId: uuidSchema,
    phone: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    roles: z.array(z.enum(ROLES)),
  })
  .meta({ id: 'StaffMember' });
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const staffInputSchema = z
  .object({
    phone: phoneSchema,
    firstName: name,
    lastName: name,
    roles: z.array(z.enum(STAFF_ROLE_VALUES)).min(1),
  })
  .meta({ id: 'StaffInput' });

export const staffRolesSchema = z
  .object({ roles: z.array(z.enum(STAFF_ROLE_VALUES)) })
  .meta({ id: 'StaffRoles' });

// ---------- content ----------

const bannerFields = {
  branchId: uuidSchema.nullable(),
  titleRu: name,
  titleKk: name,
  imageUrl: z.string().url().max(500),
  link: contentLinkSchema.nullable(),
  startsAt: isoDateTime.nullable(),
  endsAt: isoDateTime.nullable(),
  sort: z.number().int().min(0).max(1000),
};
export const bannerInputSchema = z.object(bannerFields).meta({ id: 'BannerInput' });
export const bannerPatchSchema = z
  .object(bannerFields)
  .partial()
  .strict()
  .meta({ id: 'BannerPatch' });
export const adminBannerSchema = z
  // links saved before stage 7 were free text
  .object({ id: uuidSchema, ...bannerFields, link: z.string().nullable() })
  .meta({ id: 'AdminBanner' });
export type AdminBanner = z.infer<typeof adminBannerSchema>;

export const legalVersionSchema = z
  .object({
    id: uuidSchema,
    kind: z.enum(LEGAL_KINDS),
    version: z.string(),
    bodyRu: z.string(),
    bodyKk: z.string(),
    publishedAt: isoDateTime.nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'LegalVersion' });
export type LegalVersion = z.infer<typeof legalVersionSchema>;

export const publishLegalSchema = z
  .object({
    kind: z.enum(LEGAL_KINDS),
    bodyRu: z.string().trim().min(1).max(100_000),
    bodyKk: z.string().trim().min(1).max(100_000),
  })
  .meta({ id: 'PublishLegal' });

export const UPLOAD_KINDS = ['trainer', 'class_type', 'banner'] as const;
export const UPLOAD_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

export const uploadRequestSchema = z
  .object({
    kind: z.enum(UPLOAD_KINDS),
    contentType: z.enum(UPLOAD_CONTENT_TYPES),
    size: z.number().int().min(1).max(UPLOAD_MAX_BYTES),
  })
  .meta({ id: 'UploadRequest' });

export const uploadTicketSchema = z
  .object({
    /** PUT the file here with the same Content-Type, within 5 minutes. */
    uploadUrl: z.string().url(),
    publicUrl: z.string().url(),
  })
  .meta({ id: 'UploadTicket' });

// ---------- audit ----------

export const auditQuerySchema = pageQuerySchema.extend({
  actorId: uuidSchema.optional(),
  entity: z.string().max(40).optional(),
  entityId: z.string().max(80).optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const auditEntrySchema = z
  .object({
    id: uuidSchema,
    actorId: uuidSchema.nullable(),
    actorName: z.string().nullable(),
    entity: z.string(),
    entityId: z.string(),
    action: z.string(),
    before: z.unknown(),
    after: z.unknown(),
    reason: z.string().nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'AuditEntry' });
export type AuditEntryDto = z.infer<typeof auditEntrySchema>;

export const auditPageSchema = page(auditEntrySchema).meta({ id: 'AuditPage' });

// ---------- membership status helper for the admin ----------

export const ACTIVE_MEMBERSHIP_STATUSES = [
  'pending_activation',
  'active',
  'frozen',
] as const satisfies readonly (typeof MEMBERSHIP_STATUSES)[number][];
