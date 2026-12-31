import { z } from 'zod';

/** Kazakhstan mobile number in E.164: +7 followed by 10 digits. */
export const phoneSchema = z.string().regex(/^\+7\d{10}$/, 'Phone must be E.164 +7XXXXXXXXXX');

export const uuidSchema = z.uuid();

export const localeSchema = z.enum(['ru', 'kk']);

/** Money: integer tenge, never fractional. */
export const kztSchema = z.number().int().nonnegative();

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
});

/**
 * Normalizes a Kazakhstan phone typed by a person (8 707 123-45-67, +7 (707) 1234567,
 * 7071234567) to E.164 +7XXXXXXXXXX. Returns null when it is not a full number.
 */
export function normalizePhone(input: string): string | null {
  let d = input.replace(/\D/g, '');
  if (d.length === 11 && (d.startsWith('8') || d.startsWith('7'))) d = d.slice(1);
  if (d.length !== 10) return null;
  return `+7${d}`;
}

/** Screens of the client app a banner or a mailing can open. */
export const APP_LINKS = [
  'app:schedule',
  'app:catalog',
  'app:memberships',
  'app:bookings',
] as const;
export type AppLink = (typeof APP_LINKS)[number];

/** Where a banner or a mailing leads: a screen of the app or a web page. */
export const contentLinkSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) =>
      (APP_LINKS as readonly string[]).includes(v) ||
      (/^https:\/\/[^\s/]+/.test(v) && z.url().safeParse(v).success),
    'A screen of the app or an https:// link',
  );
