import { z } from 'zod';
import {
  ALTEGIO_MODES,
  ALTEGIO_RUN_KINDS,
  ALTEGIO_RUN_STATUSES,
  ALTEGIO_TASK_STATUSES,
} from '../enums.js';
import { pageQuerySchema } from './admin.js';
import { uuidSchema } from './common.js';

// Altegio integration (stage 6, CLAUDE.md «Интеграция с Altegio»): the «Altegio» page of the
// admin. Import with a dry run, the mirror queue and the nightly reconciliation.

const isoDateTime = z.iso.datetime({ offset: true });

export const ALTEGIO_IMPORT_ENTITIES = [
  'classTypes',
  'trainers',
  'clients',
  'membershipTypes',
  'memberships',
  'sessions',
  'bookings',
] as const;
export type AltegioImportEntity = (typeof ALTEGIO_IMPORT_ENTITIES)[number];

/** What the import does (or would do, in a dry run) with one kind of entity. */
export const altegioImportCountsSchema = z
  .object({
    total: z.number().int(),
    created: z.number().int(),
    linked: z.number().int(),
    updated: z.number().int(),
    unchanged: z.number().int(),
    skipped: z.number().int(),
  })
  .meta({ id: 'AltegioImportCounts' });
export type AltegioImportCounts = z.infer<typeof altegioImportCountsSchema>;

export const altegioImportProblemSchema = z
  .object({
    entity: z.enum(ALTEGIO_IMPORT_ENTITIES),
    altegioId: z.string(),
    /** Machine code, translated in the admin (altegio.problem.<code>). */
    code: z.string(),
    /** Human hint: a name or a title, never a phone. */
    label: z.string().nullable(),
    detail: z.string().nullable(),
  })
  .meta({ id: 'AltegioImportProblem' });
export type AltegioImportProblem = z.infer<typeof altegioImportProblemSchema>;

export const altegioImportReportSchema = z
  .object({
    counts: z.record(z.enum(ALTEGIO_IMPORT_ENTITIES), altegioImportCountsSchema),
    problems: z.array(altegioImportProblemSchema),
    /** Problems past the stored limit are only counted. */
    problemsTotal: z.number().int(),
    /** Applied import: the numbers differ from the dry run it was based on. */
    changedSinceDryRun: z.boolean().optional(),
    requests: z.number().int(),
  })
  .meta({ id: 'AltegioImportReport' });
export type AltegioImportReport = z.infer<typeof altegioImportReportSchema>;

export const ALTEGIO_MISMATCH_FIELDS = [
  'balance',
  'expires',
  'frozen',
  'missing_in_altegio',
  'only_elastica',
  'only_altegio',
] as const;
export type AltegioMismatchField = (typeof ALTEGIO_MISMATCH_FIELDS)[number];

export const altegioMismatchSchema = z
  .object({
    field: z.enum(ALTEGIO_MISMATCH_FIELDS),
    membershipId: uuidSchema.nullable(),
    altegioId: z.string().nullable(),
    clientId: uuidSchema.nullable(),
    clientName: z.string().nullable(),
    typeName: z.string().nullable(),
    ours: z.string().nullable(),
    theirs: z.string().nullable(),
  })
  .meta({ id: 'AltegioMismatch' });
export type AltegioMismatch = z.infer<typeof altegioMismatchSchema>;

export const altegioReconcileReportSchema = z
  .object({
    /** Linked memberships compared. */
    total: z.number().int(),
    matched: z.number().int(),
    /** matched / total, 100 when there is nothing to compare. */
    matchedPercent: z.number(),
    mismatches: z.array(altegioMismatchSchema),
    requests: z.number().int(),
  })
  .meta({ id: 'AltegioReconcileReport' });
export type AltegioReconcileReport = z.infer<typeof altegioReconcileReportSchema>;

export const altegioRunSchema = z
  .object({
    id: uuidSchema,
    kind: z.enum(ALTEGIO_RUN_KINDS),
    dryRun: z.boolean(),
    status: z.enum(ALTEGIO_RUN_STATUSES),
    startedByName: z.string().nullable(),
    basedOnId: uuidSchema.nullable(),
    error: z.string().nullable(),
    startedAt: isoDateTime,
    finishedAt: isoDateTime.nullable(),
    /** Import: counts per entity. Reconcile: total / matched / percent. */
    import: altegioImportReportSchema.nullable(),
    reconcile: altegioReconcileReportSchema.nullable(),
  })
  .meta({ id: 'AltegioRun' });
export type AltegioRun = z.infer<typeof altegioRunSchema>;

export const altegioRunsQuerySchema = z.object({
  kind: z.enum(ALTEGIO_RUN_KINDS).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type AltegioRunsQuery = z.infer<typeof altegioRunsQuerySchema>;

export const altegioRunListSchema = z.array(altegioRunSchema).meta({ id: 'AltegioRunList' });

export const altegioTaskCountsSchema = z
  .object({
    pending: z.number().int(),
    processing: z.number().int(),
    failed: z.number().int(),
    sentLastDay: z.number().int(),
    skippedLastDay: z.number().int(),
  })
  .meta({ id: 'AltegioTaskCounts' });

export const altegioStatusSchema = z
  .object({
    mode: z.enum(ALTEGIO_MODES),
    /** Which secrets the server has (values are never sent). */
    credentials: z.object({
      partnerToken: z.boolean(),
      userToken: z.boolean(),
      apiKey: z.boolean(),
      chainId: z.boolean(),
    }),
    configured: z.boolean(),
    branches: z.array(
      z.object({ id: uuidSchema, name: z.string(), locationId: z.string().nullable() }),
    ),
    running: altegioRunSchema.nullable(),
    lastDryRun: altegioRunSchema.nullable(),
    lastImport: altegioRunSchema.nullable(),
    lastReconcile: altegioRunSchema.nullable(),
    tasks: altegioTaskCountsSchema,
    reconcileTime: z.string(),
  })
  .meta({ id: 'AltegioStatus' });
export type AltegioStatus = z.infer<typeof altegioStatusSchema>;

export const altegioSetModeSchema = z
  .strictObject({ mode: z.enum(ALTEGIO_MODES) })
  .meta({ id: 'AltegioSetMode' });

export const altegioCheckSchema = z
  .object({
    ok: z.boolean(),
    checks: z.array(
      z.object({
        /** credentials | location:<branch name> | clients_api */
        name: z.string(),
        ok: z.boolean(),
        error: z.string().nullable(),
      }),
    ),
  })
  .meta({ id: 'AltegioCheck' });
export type AltegioCheck = z.infer<typeof altegioCheckSchema>;

export const altegioApplyImportSchema = z
  .strictObject({ dryRunId: uuidSchema })
  .meta({ id: 'AltegioApplyImport' });

export const altegioPushMembershipSchema = z
  .strictObject({ membershipId: uuidSchema })
  .meta({ id: 'AltegioPushMembership' });

export const altegioPushResultSchema = z
  .object({ result: z.string() })
  .meta({ id: 'AltegioPushResult' });

export const altegioTasksQuerySchema = pageQuerySchema.extend({
  status: z.enum(ALTEGIO_TASK_STATUSES).optional(),
});
export type AltegioTasksQuery = z.infer<typeof altegioTasksQuerySchema>;

export const altegioTaskSchema = z
  .object({
    id: uuidSchema,
    entity: z.enum(['booking', 'membership', 'session']),
    entityId: uuidSchema,
    status: z.enum(ALTEGIO_TASK_STATUSES),
    attempts: z.number().int(),
    /** null = as soon as possible */
    nextAttemptAt: isoDateTime.nullable(),
    lastError: z.string().nullable(),
    result: z.string().nullable(),
    createdAt: isoDateTime,
    updatedAt: isoDateTime,
  })
  .meta({ id: 'AltegioTask' });
export type AltegioTask = z.infer<typeof altegioTaskSchema>;

export const altegioTasksPageSchema = z
  .object({ items: z.array(altegioTaskSchema), total: z.number().int() })
  .meta({ id: 'AltegioTasksPage' });

export const altegioRetryTasksSchema = z
  .strictObject({ ids: z.array(uuidSchema).max(500).optional() })
  .meta({ id: 'AltegioRetryTasks' });

export const altegioRetryResultSchema = z
  .object({ retried: z.number().int() })
  .meta({ id: 'AltegioRetryResult' });
