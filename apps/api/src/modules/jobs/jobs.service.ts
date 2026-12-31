import { Inject, Injectable, Logger } from '@nestjs/common';
import { BookingsService } from '../bookings/bookings.service.js';
import { CampaignsService } from '../campaigns/campaigns.service.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import { ReceiptsService } from '../notifications/receipts.service.js';
import { OrdersService } from '../payments/orders.service.js';
import { ScheduleService } from '../schedule/schedule.service.js';
import { WaitlistService } from '../waitlist/waitlist.service.js';

const MIN = 60_000;

/**
 * Background jobs. Each one is a service method taking `now`, so tests call them directly;
 * BullMQ only runs them on a schedule. All jobs are idempotent and safe to run on several
 * instances at once (row locks and conditional updates).
 */
@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(MembershipsService) private readonly memberships: MembershipsService,
    @Inject(ScheduleService) private readonly schedule: ScheduleService,
    @Inject(WaitlistService) private readonly waitlist: WaitlistService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(CampaignsService) private readonly campaigns: CampaignsService,
    @Inject(ReceiptsService) private readonly receipts: ReceiptsService,
  ) {}

  readonly jobs: Record<string, { everyMs: number; run: (now?: Date) => Promise<number> }> = {
    reminders: { everyMs: MIN, run: (now) => this.bookings.sendReminders(now) },
    'no-shows': { everyMs: MIN, run: (now) => this.bookings.markNoShows(now) },
    'waitlist-offers': { everyMs: MIN, run: (now) => this.waitlist.expireOffers(now) },
    'complete-sessions': { everyMs: 5 * MIN, run: (now) => this.schedule.completeEnded(now) },
    'memberships-expire': { everyMs: 5 * MIN, run: (now) => this.memberships.expireDue(now) },
    'memberships-unfreeze': { everyMs: 5 * MIN, run: (now) => this.memberships.unfreezeDue(now) },
    'memberships-auto-activate': {
      everyMs: 15 * MIN,
      run: (now) => this.memberships.autoActivateDue(now),
    },
    'memberships-expiring-notice': {
      everyMs: 60 * MIN,
      run: (now) => this.memberships.notifyExpiring(now),
    },
    'campaigns-send': { everyMs: MIN, run: (now) => this.campaigns.sendDue(now) },
    'push-receipts': { everyMs: 5 * MIN, run: (now) => this.receipts.check(now) },
    'orders-expire': { everyMs: MIN, run: (now) => this.orders.expireDue(now) },
    'generate-sessions': {
      everyMs: 60 * MIN,
      run: (now) => this.schedule.generateFromTemplates(now),
    },
  };

  async run(name: string, now?: Date): Promise<number> {
    const job = this.jobs[name];
    if (!job) throw new Error(`Unknown job ${name}`);
    const n = await job.run(now);
    if (n) this.logger.log(`${name}: ${n}`);
    return n;
  }

  /** All jobs once, in a safe order (tests and manual runs). */
  async runAll(now?: Date) {
    const order = [
      'complete-sessions',
      'no-shows',
      'memberships-unfreeze',
      'memberships-auto-activate',
      'memberships-expire',
      'waitlist-offers',
      'reminders',
      'memberships-expiring-notice',
      'campaigns-send',
      'push-receipts',
      'orders-expire',
      'generate-sessions',
    ];
    const out: Record<string, number> = {};
    for (const name of order) out[name] = await this.run(name, now);
    return out;
  }
}
