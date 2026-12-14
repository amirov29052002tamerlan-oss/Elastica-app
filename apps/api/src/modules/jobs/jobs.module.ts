import {
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { ENV, type Env } from '../../config/env.js';
import { JobsService } from './jobs.service.js';

export const MAINTENANCE_QUEUE = 'maintenance';

/** Registers repeatable BullMQ jobs and a worker that runs them (JOBS_ENABLED=true). */
@Module({
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(JobsModule.name);
  private queue?: Queue;
  private worker?: Worker;
  private connections: Redis[] = [];

  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap() {
    if (!this.env.JOBS_ENABLED) return;
    const conn = () => {
      const c = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      this.connections.push(c);
      return c;
    };
    this.queue = new Queue(MAINTENANCE_QUEUE, { connection: conn() });
    for (const [name, job] of Object.entries(this.jobs.jobs)) {
      await this.queue.upsertJobScheduler(
        name,
        { every: job.everyMs },
        {
          name,
          opts: {
            removeOnComplete: 100,
            removeOnFail: 500,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
          },
        },
      );
    }
    this.worker = new Worker(MAINTENANCE_QUEUE, (job) => this.jobs.run(job.name), {
      connection: conn(),
      concurrency: 1,
    });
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
