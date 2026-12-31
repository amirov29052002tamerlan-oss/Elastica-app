import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  altegioApplyImportSchema,
  type AltegioCheck,
  altegioCheckSchema,
  altegioPushMembershipSchema,
  altegioPushResultSchema,
  altegioRetryResultSchema,
  altegioRetryTasksSchema,
  altegioRunListSchema,
  altegioRunSchema,
  type AltegioRunsQuery,
  altegioRunsQuerySchema,
  altegioSetModeSchema,
  type AltegioStatus,
  altegioStatusSchema,
  type AltegioTasksQuery,
  altegioTasksPageSchema,
  altegioTasksQuerySchema,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../../common/auth/auth-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import {
  ApiIdParam,
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  zp,
} from '../../../common/zod/zod.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { AltegioGateway, asAppException } from './altegio.gateway.js';
import { AltegioImportService } from './import/import.service.js';
import { AltegioSyncService } from './mirror/sync.service.js';
import { AltegioReconcileService } from './reconcile/reconcile.service.js';
import { AltegioRunsService } from './runs.service.js';

/**
 * «Настройки → Altegio» of the admin. The owner switches the mode and runs the import;
 * admins see the state, run a reconciliation and handle the sync queue.
 * Long runs go on in the background: the answer is the run, polled by its id.
 */
@ApiTags('admin-altegio')
@ApiBearerAuth()
@Controller('admin/integrations/altegio')
export class AltegioAdminController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AltegioGateway) private readonly gateway: AltegioGateway,
    @Inject(AltegioRunsService) private readonly runs: AltegioRunsService,
    @Inject(AltegioImportService) private readonly importer: AltegioImportService,
    @Inject(AltegioReconcileService) private readonly reconciler: AltegioReconcileService,
    @Inject(AltegioSyncService) private readonly sync: AltegioSyncService,
  ) {}

  @Get()
  @Roles('admin')
  @ApiZodResponse(altegioStatusSchema)
  async status(): Promise<AltegioStatus> {
    const s = await this.settings.get();
    const c = this.gateway.credentials;
    const branches = await this.prisma.branch.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, altegioId: true },
    });
    const [running, lastDryRun, lastImport, lastReconcile, tasks] = await Promise.all([
      this.runs.latest({ status: 'running' }),
      this.runs.latest({ kind: 'import', dryRun: true }),
      this.runs.latest({ kind: 'import', dryRun: false }),
      this.runs.latest({ kind: 'reconcile' }),
      this.sync.counts(),
    ]);
    return {
      mode: s.altegio_mode,
      credentials: {
        partnerToken: !!c.partnerToken,
        userToken: !!c.userToken,
        apiKey: !!c.apiKey,
        chainId: !!c.chainId,
      },
      configured: this.gateway.configured,
      branches: branches.map((b) => ({ id: b.id, name: b.name, locationId: b.altegioId })),
      running,
      lastDryRun,
      lastImport,
      lastReconcile,
      tasks,
      reconcileTime: s.altegio_reconcile_time,
    };
  }

  /** off → import → mirror → off. Audited as a settings change. */
  @Put('mode')
  @Roles('owner')
  @ApiZodBody(altegioSetModeSchema)
  @ApiZodResponse(altegioStatusSchema)
  async setMode(
    @Body(zp(altegioSetModeSchema)) body: z.infer<typeof altegioSetModeSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    await this.settings.update({ altegio_mode: body.mode }, user.id);
    return this.status();
  }

  /** «Проверить подключение»: tokens, each linked location, the clients API. */
  @Post('check')
  @Roles('admin')
  @HttpCode(200)
  @ApiZodResponse(altegioCheckSchema)
  async check(): Promise<AltegioCheck> {
    const missing = [
      ...(this.gateway.credentials.partnerToken ? [] : ['ALTEGIO_PARTNER_TOKEN']),
      ...(this.gateway.credentials.userToken ? [] : ['ALTEGIO_USER_TOKEN']),
      ...(this.gateway.credentials.apiKey ? [] : ['ALTEGIO_API_KEY']),
      ...(this.gateway.credentials.chainId ? [] : ['ALTEGIO_CHAIN_ID']),
    ];
    const checks: AltegioCheck['checks'] = [
      { name: 'credentials', ok: !missing.length, error: missing.join(', ') || null },
    ];
    if (missing.length) return { ok: false, checks };
    const api = this.gateway.api();
    const branches = await this.prisma.branch.findMany({
      where: { isActive: true, altegioId: { not: null } },
      orderBy: { name: 'asc' },
    });
    if (!branches.length) checks.push({ name: 'locations', ok: false, error: 'NO_LOCATION' });
    for (const b of branches) {
      const name = `location:${b.name}`;
      try {
        await api.eventServices(b.altegioId!);
        await api.teamMembers(b.altegioId!);
        checks.push({ name, ok: true, error: null });
      } catch (e) {
        const err = asAppException(e) as { details?: { code?: string } };
        checks.push({ name, ok: false, error: err.details?.code ?? 'INTERNAL' });
      }
    }
    return { ok: checks.every((c) => c.ok), checks };
  }

  @Get('runs')
  @Roles('admin')
  @ApiZodQuery(altegioRunsQuerySchema)
  @ApiZodResponse(altegioRunListSchema)
  listRuns(@Query(zp(altegioRunsQuerySchema)) q: AltegioRunsQuery) {
    return this.runs.list(q.kind, q.limit);
  }

  @Get('runs/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodResponse(altegioRunSchema)
  run(@Param('id', ParseUUIDPipe) id: string) {
    return this.runs.get(id);
  }

  /** «Пробный прогон»: reads Altegio and stores what the import would do. */
  @Post('import/dry-run')
  @Roles('owner')
  @HttpCode(202)
  @ApiZodResponse(altegioRunSchema, 202)
  async dryRun(@CurrentUser() user: AuthUser) {
    const run = await this.importer.start({ dryRun: true, actorId: user.id });
    void this.importer.execute(run.id).catch(() => undefined); // stored on the run
    return this.runs.get(run.id);
  }

  /** «Применить»: the import itself, after a finished dry run, in the `import` mode. */
  @Post('import/apply')
  @Roles('owner')
  @HttpCode(202)
  @ApiZodBody(altegioApplyImportSchema)
  @ApiZodResponse(altegioRunSchema, 202)
  async apply(
    @Body(zp(altegioApplyImportSchema)) body: z.infer<typeof altegioApplyImportSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    const run = await this.importer.start({
      dryRun: false,
      actorId: user.id,
      dryRunId: body.dryRunId,
    });
    void this.importer.execute(run.id).catch(() => undefined);
    return this.runs.get(run.id);
  }

  /** «Сверить сейчас». */
  @Post('reconcile')
  @Roles('admin')
  @HttpCode(202)
  @ApiZodResponse(altegioRunSchema, 202)
  async reconcile(@CurrentUser() user: AuthUser) {
    const run = await this.reconciler.start(user.id);
    void this.reconciler.execute(run.id).catch(() => undefined);
    return this.runs.get(run.id);
  }

  /** «Отправить наше значение в Altegio» for one row of the reconciliation. */
  @Post('reconcile/push')
  @Roles('admin')
  @HttpCode(200)
  @ApiZodBody(altegioPushMembershipSchema)
  @ApiZodResponse(altegioPushResultSchema)
  async push(
    @Body(zp(altegioPushMembershipSchema)) body: z.infer<typeof altegioPushMembershipSchema>,
  ) {
    try {
      return { result: await this.sync.pushMembership(body.membershipId) };
    } catch (e) {
      throw asAppException(e);
    }
  }

  @Get('tasks')
  @Roles('admin')
  @ApiZodQuery(altegioTasksQuerySchema)
  @ApiZodResponse(altegioTasksPageSchema)
  tasks(@Query(zp(altegioTasksQuerySchema)) q: AltegioTasksQuery) {
    return this.sync.list(q);
  }

  /** «Повторить» (given ids) or «Повторить все» (no ids). */
  @Post('tasks/retry')
  @Roles('admin')
  @HttpCode(200)
  @ApiZodBody(altegioRetryTasksSchema)
  @ApiZodResponse(altegioRetryResultSchema)
  async retry(@Body(zp(altegioRetryTasksSchema)) body: z.infer<typeof altegioRetryTasksSchema>) {
    return { retried: await this.sync.retry(body.ids) };
  }
}
