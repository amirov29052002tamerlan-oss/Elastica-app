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
