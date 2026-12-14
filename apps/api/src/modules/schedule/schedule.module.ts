import { Global, Module } from '@nestjs/common';
import { ScheduleController } from './schedule.controller.js';
import { ScheduleService } from './schedule.service.js';
import { SeatEvents } from './seat-events.js';

@Global()
@Module({
  controllers: [ScheduleController],
  providers: [ScheduleService, SeatEvents],
  exports: [ScheduleService, SeatEvents],
})
export class ScheduleModule {}
