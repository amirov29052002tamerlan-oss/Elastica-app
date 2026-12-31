import { z } from 'zod';
import { CAMPAIGN_STATUSES } from '../enums.js';
import { contentLinkSchema, uuidSchema } from './common.js';

// Mailings (stage 7, CLAUDE.md «Админ-панель», п. 7): push and an in-app message to a segment
// of clients who agreed to receive news and offers.

const isoDateTime = z.iso.datetime({ offset: true });

export const SEGMENT_KINDS = ['all', 'sleeping', 'ending', 'lapsed', 'newcomers'] as const;
export type SegmentKind = (typeof SEGMENT_KINDS)[number];

/** Which numbers each segment uses and their defaults; the form and the server share them. */
export const SEGMENT_PARAMS: Record<SegmentKind, { days?: number; visits?: number }> = {
  /** Every client. */
  all: {},
  /** Has a membership, no visits for `days` and no upcoming booking. */
  sleeping: { days: 14 },
  /** The last membership has at most `visits` classes or `days` days left. */
  ending: { visits: 2, days: 7 },
  /** The last membership ended within `days`, no new one. */
  lapsed: { days: 60 },
  /** Came 1..`visits` times, has no membership now. */
  newcomers: { visits: 2 },
};

export const segmentSchema = z
  .object({
    kind: z.enum(SEGMENT_KINDS),
    days: z.number().int().min(1).max(365).optional(),
    visits: z.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'CampaignSegment' });
export type CampaignSegment = z.infer<typeof segmentSchema>;

const fields = {
  // lengths fit the lock screen of iOS and Android
  titleRu: z.string().trim().min(1).max(60),
  titleKk: z.string().trim().min(1).max(60),
  bodyRu: z.string().trim().min(1).max(500),
  bodyKk: z.string().trim().min(1).max(500),
  link: contentLinkSchema.nullable(),
  segment: segmentSchema,
  branchId: uuidSchema.nullable(),
};
export const campaignInputSchema = z.strictObject(fields).meta({ id: 'CampaignInput' });
export type CampaignInput = z.infer<typeof campaignInputSchema>;

export const campaignStatsSchema = z
  .object({
    /** Rows prepared for sending (clients of the segment who agreed). */
    recipients: z.number().int(),
    pending: z.number().int(),
    sent: z.number().int(),
    skipped: z.number().int(),
    /** Sent to clients with at least one device that takes pushes. */
    withPush: z.number().int(),
    /** Confirmed by a receipt from Apple / Google. */
    delivered: z.number().int(),
    pushFailed: z.number().int(),
    opened: z.number().int(),
    skippedByReason: z.record(z.string(), z.number().int()),
  })
  .meta({ id: 'CampaignStats' });
export type CampaignStats = z.infer<typeof campaignStatsSchema>;

export const campaignSchema = z
  .object({
    id: uuidSchema,
    ...fields,
    link: z.string().nullable(),
    status: z.enum(CAMPAIGN_STATUSES),
    scheduledAt: isoDateTime.nullable(),
    startedAt: isoDateTime.nullable(),
    finishedAt: isoDateTime.nullable(),
    audienceSize: z.number().int().nullable(),
    createdByName: z.string(),
    createdAt: isoDateTime,
    stats: campaignStatsSchema,
    /** Waits for the end of the quiet hours. */
    quietUntil: isoDateTime.nullable(),
  })
  .meta({ id: 'Campaign' });
export type CampaignDto = z.infer<typeof campaignSchema>;

export const audienceQuerySchema = z
  .object({ segment: segmentSchema, branchId: uuidSchema.nullable() })
  .meta({ id: 'AudienceQuery' });

export const audienceSchema = z
  .object({
    /** Everyone in the segment. */
    total: z.number().int(),
    /** Of them, agreed to news and offers: these get the message. */
    consented: z.number().int(),
    /** Of those, with a device that takes pushes. */
    withPush: z.number().int(),
  })
  .meta({ id: 'CampaignAudience' });
export type CampaignAudience = z.infer<typeof audienceSchema>;

export const scheduleCampaignSchema = z
  .object({ at: isoDateTime })
  .meta({ id: 'ScheduleCampaign' });

export const testCampaignResultSchema = z
  .object({ devices: z.number().int() })
  .meta({ id: 'CampaignTestResult' });
