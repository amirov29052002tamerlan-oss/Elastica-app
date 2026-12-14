import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { HttpErrorFilter } from './common/errors/http-error.filter.js';
import { ConfigModule } from './config/config.module.js';
import { HealthController } from './health/health.controller.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { CheckinsModule } from './modules/checkins/checkins.module.js';
import { ClientsModule } from './modules/clients/clients.module.js';
import { AltegioModule } from './modules/integrations/altegio/altegio.module.js';
import { MembershipsModule } from './modules/memberships/memberships.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ScheduleModule } from './modules/schedule/schedule.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    AuthModule,
    ClientsModule,
    StaffModule,
    ScheduleModule,
    BookingsModule,
    MembershipsModule,
    CheckinsModule,
    PaymentsModule,
    NotificationsModule,
    ReportsModule,
    SettingsModule,
    AltegioModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: HttpErrorFilter }],
})
export class AppModule {}
