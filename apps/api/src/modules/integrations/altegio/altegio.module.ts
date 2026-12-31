import {
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { ENV, type Env } from '../../../config/env.js';
import { AltegioAdminController } from './altegio-admin.controller.js';
import { ALTEGIO_OPTIONS, AltegioGateway } from './altegio.gateway.js';
import { AltegioImportService } from './import/import.service.js';
import { AltegioSyncService } from './mirror/sync.service.js';
import { AltegioReconcileService } from './reconcile/reconcile.service.js';
import { AltegioRunsService } from './runs.service.js';

export const ALTEGIO_QUEUE = 'altegio';

const MIN = 60_000;

/**
 * Altegio adapter (CLAUDE.md «Интеграция с Altegio»): import with a dry run, the mirror queue
 * and the nightly reconciliation. Its jobs run on their own BullMQ queue, so slow Altegio
 * calls (5 requests a second at most) never hold up reminders or no-shows.
 */
@Module({
  controllers: [AltegioAdminController],
  providers: [
    { provide: ALTEGIO_OPTIONS, useValue: {} },
    AltegioGateway,
    AltegioRunsService,
    AltegioImportService,
    AltegioSyncService,
    AltegioReconcileService,
  ],
  exports: [AltegioImportService, AltegioSyncService, AltegioReconcileService, AltegioGateway],
})
export class AltegioModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AltegioModule.name);
  private queue?: Queue;
  private worker?: Worker;
  private connections: Redis[] = [];

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(AltegioSyncService) private readonly sync: AltegioSyncService,
    @Inject(AltegioReconcileService) private readonly reconcile: AltegioReconcileService,
  ) {}

  readonly jobs: Record<string, { everyMs: number; run: () => Promise<number> }> = {
    'altegio-sync': { everyMs: 10_000, run: () => this.sync.processDue() },
    'altegio-nightly': { everyMs: 5 * MIN, run: () => this.reconcile.nightly() },
    'altegio-cleanup': { everyMs: 60 * MIN, run: () => this.sync.cleanup() },
  };

  async onApplicationBootstrap() {
    if (!this.env.JOBS_ENABLED) return;
    const conn = () => {
      const c = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      this.connections.push(c);
      return c;
    };
    this.queue = new Queue(ALTEGIO_QUEUE, { connection: conn() });
    for (const [name, job] of Object.entries(this.jobs)) {
      await this.queue.upsertJobScheduler(
        name,
        { every: job.everyMs },
        { name, opts: { removeOnComplete: 100, removeOnFail: 500 } },
      );
    }
    this.worker = new Worker(
      ALTEGIO_QUEUE,
      async (job) => {
        const n = await this.jobs[job.name]?.run();
        if (n) this.logger.log(`${job.name}: ${n}`);
        return n;
      },
      { connection: conn(), concurrency: 1 },
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(`job ${job?.name} failed: ${err.message}`),
    );
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
    await Promise.all(this.connections.map((c) => c.quit().catch(() => undefined)));
  }
}
