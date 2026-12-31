import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { Clock } from './common/clock.js';
import { HttpErrorFilter } from './common/errors/http-error.filter.js';
import { IdempotencyInterceptor } from './common/idempotency/idempotency.interceptor.js';
import { RedisModule } from './common/redis/redis.module.js';
import { ConfigModule } from './config/config.module.js';
import { HealthController } from './health/health.controller.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { CampaignsModule } from './modules/campaigns/campaigns.module.js';
import { CheckinsModule } from './modules/checkins/checkins.module.js';
import { ClientsModule } from './modules/clients/clients.module.js';
import { ContentModule } from './modules/content/content.module.js';
import { AltegioModule } from './modules/integrations/altegio/altegio.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { MembershipsModule } from './modules/memberships/memberships.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ScheduleModule } from './modules/schedule/schedule.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { WaitlistModule } from './modules/waitlist/waitlist.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Global()
@Module({ providers: [Clock], exports: [Clock] })
class ClockModule {}

@Module({
  imports: [
    ConfigModule,
    ClockModule,
    PrismaModule,
    RedisModule,
    SettingsModule,
    NotificationsModule,
    AuthModule,
    ClientsModule,
    ContentModule,
    StaffModule,
    MembershipsModule,
    ScheduleModule,
    BookingsModule,
    WaitlistModule,
    CheckinsModule,
    RealtimeModule,
    PaymentsModule,
    ReportsModule,
    CampaignsModule,
    AltegioModule,
    JobsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
})
export class AppModule {}
