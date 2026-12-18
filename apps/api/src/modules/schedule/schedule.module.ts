import { Global, Module } from '@nestjs/common';
import { ScheduleAdminController } from './schedule-admin.controller.js';
import { ScheduleAdminService } from './schedule-admin.service.js';
import { ScheduleController } from './schedule.controller.js';
import { ScheduleService } from './schedule.service.js';
import { SeatEvents } from './seat-events.js';

@Global()
@Module({
  controllers: [ScheduleController, ScheduleAdminController],
  providers: [ScheduleService, ScheduleAdminService, SeatEvents],
  exports: [ScheduleService, SeatEvents],
})
export class ScheduleModule {}
