import { z } from 'zod';

// Business rules live in the `settings` table and are edited by the owner without a release.
// This file is the single source of keys, value types and defaults (from CLAUDE.md, "Бизнес-правила").
// Seed writes these defaults; the API reads the table and falls back to them.

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const settingsSchema = z.object({
  timezone: z.string().default('Asia/Almaty'),

  booking_window_days: z.number().int().min(1).default(14),
  booking_close_minutes: z.number().int().min(0).default(0),
  free_cancel_hours: z.number().min(0).default(12),
  late_cancel_burns: z.boolean().default(true),
  no_show_burns: z.boolean().default(true),
  no_show_after_end_min: z.number().int().min(0).default(30),
  max_active_bookings: z.number().int().min(1).default(10),
  reminder_hours: z.number().min(0).default(2),

  checkin_open_min: z.number().int().min(0).default(30),
  checkin_close_min: z.number().int().min(0).default(15),
  checkin_mode: z.enum(['kiosk_qr', 'client_qr']).default('kiosk_qr'),
  checkin_rate_limit_per_min: z.number().int().min(1).default(10),
  qr_rotate_sec: z.number().int().min(5).default(30),
  qr_token_ttl_sec: z.number().int().min(10).default(60),
  geo_check_enabled: z.boolean().default(false),
  geo_radius_m: z.number().int().min(10).default(200),

  waitlist_enabled: z.boolean().default(true),
  waitlist_confirm_minutes: z.number().int().min(1).default(30),
  waitlist_auto_book_hours: z.number().min(0).default(2),

  auto_activate_days: z.number().int().min(1).default(30),
  order_ttl_minutes: z.number().int().min(1).default(15),

  notify_visits_left: z.number().int().min(0).default(2),
  notify_expiry_days: z.number().int().min(0).default(3),
  quiet_hours_start: hhmm.default('22:00'),
  quiet_hours_end: hhmm.default('09:00'),
  /** Mailings one client can get in any 7 days; the rest are skipped. */
  marketing_max_per_week: z.number().int().min(1).max(7).default(2),

  otp_ttl_sec: z.number().int().min(30).default(300),
  otp_max_attempts: z.number().int().min(1).default(5),
  otp_resend_sec: z.number().int().min(0).default(60),
  otp_max_per_hour: z.number().int().min(1).default(5),
  /** Every code is a paid SMS: caps for one address (the studio Wi-Fi is one) and for everybody. */
  otp_max_per_hour_ip: z.number().int().min(1).default(30),
  otp_max_per_day_total: z.number().int().min(1).default(1000),

  /** Older versions of the app show «Обновите приложение»; null = every version works. */
  min_app_version: z
    .string()
    .regex(/^\d+\.\d+\.\d+$/)
    .nullable()
    .default(null),
  /** Where that screen leads. */
  app_store_url: z
    .url({ protocol: /^https$/ })
    .nullable()
    .default(null),
  google_play_url: z
    .url({ protocol: /^https$/ })
    .nullable()
    .default(null),

  /** Shown in the app profile («Связь со студией»). Filled in the admin. */
  studio_contacts: z
    .object({
      phone: z.string().nullable().default(null),
      whatsapp: z.string().nullable().default(null),
      instagram: z.string().nullable().default(null),
      two_gis_url: z.string().nullable().default(null),
    })
    .default({ phone: null, whatsapp: null, instagram: null, two_gis_url: null }),

  // Altegio (CLAUDE.md «Интеграция с Altegio»). Tokens and chain id are in .env,
  // the location id of each branch is on the branch.
  altegio_mode: z.enum(['import', 'mirror', 'off']).default('off'),
  /** Import: how many weeks of the Altegio schedule to bring over. */
  altegio_import_weeks: z.number().int().min(0).max(12).default(4),
  /** Nightly reconciliation of balances, studio time. */
  altegio_reconcile_time: hhmm.default('03:00'),
  /** Mirror: attempts before a sync task is marked failed and waits for a person. */
  altegio_sync_max_attempts: z.number().int().min(1).max(50).default(10),

  // Payments. The provider itself (mock / Kaspi) is chosen in .env (PAYMENT_PROVIDER): it goes
  // with the merchant keys and contract, so it is a deploy decision, not an admin switch.
  /** Buying in the app; off = the catalog shows «contact the studio». */
  online_sale_enabled: z.boolean().default(true),
  /** Manual Kaspi mode: Kaspi Pay link used when a membership type has no link of its own. */
  kaspi_manual_url: z.string().url().nullable().default(null),
  /** A trial membership can be bought online once per client. */
  trial_once_per_client: z.boolean().default(true),
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

export const SETTING_KEYS = Object.keys(settingsSchema.shape) as SettingKey[];

/** Merge stored rows over defaults; unknown keys are ignored, bad values throw. */
export function resolveSettings(rows: ReadonlyArray<{ key: string; value: unknown }>): Settings {
  const raw: Record<string, unknown> = {};
  for (const row of rows) {
    if (row.key in settingsSchema.shape) raw[row.key] = row.value;
  }
  return settingsSchema.parse(raw);
}
