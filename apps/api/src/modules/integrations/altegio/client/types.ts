import { z } from 'zod';

// Shapes of the Altegio answers we read, from developer.alteg.io (Business Management API v1
// for group events and memberships, v3 for clients and team members). Only the fields we use
// are declared; unknown fields are ignored, and numbers that Altegio sometimes sends as
// strings are coerced. Anything here that is not yet confirmed on a real account is marked.

const id = z.union([z.number(), z.string()]).transform((v) => String(v));
const num = z.coerce.number();
const str = z.string().nullish();

/** v1 envelope: `{ success, data, meta }`. */
export const v1Envelope = <T extends z.ZodType>(data: T) =>
  z.object({ success: z.boolean().optional(), data, meta: z.unknown().optional() });

/** v3 list page: `{ object: 'list', data, has_more, next_cursor }`. */
export const v3Page = <T extends z.ZodType>(item: T) =>
  z.object({
    data: z.array(item),
    has_more: z.boolean().optional(),
    next_cursor: z.string().nullish(),
  });

// ---------- v3 ----------

export const altegioClientSchema = z.object({
  id,
  name: str,
  surname: str,
  phone: str,
  birth_day: num.nullish(),
  birth_month: num.nullish(),
  birth_year: num.nullish(),
});
export type AltegioClient = z.infer<typeof altegioClientSchema>;

export const altegioTeamMemberSchema = z.object({
  id,
  name: z.string(),
  specialization: str,
  dismissal_date: str,
});
export type AltegioTeamMember = z.infer<typeof altegioTeamMemberSchema>;

// ---------- v1: group events ----------

export const altegioServiceSchema = z.object({
  id,
  title: z.string(),
  category_id: id.nullish(),
});
export type AltegioService = z.infer<typeof altegioServiceSchema>;

export const altegioEventSchema = z.object({
  id,
  service_id: id,
  staff_id: id,
  /** Location time, «YYYY-MM-DD HH:MM:SS» (an ISO string with an offset is accepted too). */
  date: z.string(),
  /** Seconds (the create endpoint documents seconds; to confirm on a real account). */
  length: num,
  capacity: num,
  records_count: num.nullish(),
  service: z.object({ id, title: z.string(), category_id: id.nullish() }).nullish(),
});
export type AltegioEvent = z.infer<typeof altegioEventSchema>;

/** Appointment (record) of a client; `activity_id` > 0 for a group event. */
export const altegioAppointmentSchema = z.object({
  id,
  activity_id: id.nullish(),
  client: z.object({ id }).nullish(),
  attendance: num.nullish(),
  deleted: z.boolean().nullish(),
});
export type AltegioAppointment = z.infer<typeof altegioAppointmentSchema>;

// ---------- v1: memberships ----------

const linkTarget = z.object({ id, title: str, category_id: id.nullish() }).nullish();

export const altegioBalanceContainerSchema = z.object({
  links: z
    .array(
      z.object({
        count: num.nullish(),
        is_unlimited: z.boolean().nullish(),
        service: linkTarget,
        category: linkTarget,
      }),
    )
    .default([]),
});

export const altegioMembershipTypeSchema = z.object({
  id,
  title: z.string(),
  cost: num.nullish(),
  period: num.nullish(),
  /** 1 day, 2 week, 3 month, 4 year */
  period_unit_id: num.nullish(),
  allow_freeze: z.boolean().nullish(),
  freeze_limit: num.nullish(),
  freeze_limit_unit_id: num.nullish(),
  is_united_balance: z.boolean().nullish(),
  is_united_balance_unlimited: z.boolean().nullish(),
  united_balance_services_count: num.nullish(),
  /** 1 on sale, 2 on first use, 3 from a date */
  expiration_type_id: num.nullish(),
  autoactivation_time: num.nullish(),
  autoactivation_time_unit_id: num.nullish(),
  is_archived: z.boolean().nullish(),
  balance_container: altegioBalanceContainerSchema.nullish(),
});
export type AltegioMembershipType = z.infer<typeof altegioMembershipTypeSchema>;

export const altegioMembershipSchema = z.object({
  id,
  number: str,
  is_frozen: z.boolean().nullish(),
  freeze_period: num.nullish(),
  period: num.nullish(),
  period_unit_id: num.nullish(),
  created_date: str,
  activated_date: str,
  expiration_date: str,
  is_united_balance: z.boolean().nullish(),
  is_united_balance_unlimited: z.boolean().nullish(),
  /** Visits left on a united balance. */
  united_balance_services_count: num.nullish(),
  status: z.object({ id: num.nullish(), title: str, slug: str }).nullish(),
  balance_container: altegioBalanceContainerSchema.nullish(),
  type: altegioMembershipTypeSchema.nullish(),
});
export type AltegioMembership = z.infer<typeof altegioMembershipSchema>;

/** Body of `set_balance`. */
export type AltegioSetBalance =
  | { united_balance_services_count: number }
  | { services_balance_count: Array<{ service_id: number; balance: number }> };

/** Body of create / update group event. */
export interface AltegioEventInput {
  date: string;
  service_id: number;
  team_member_id: number;
  capacity: number;
  /** seconds */
  length: number;
  force: boolean;
}

/** Attendance of an appointment: -1 no-show, 0 waiting, 1 came, 2 confirmed. */
export type AltegioAttendance = -1 | 0 | 1 | 2;
