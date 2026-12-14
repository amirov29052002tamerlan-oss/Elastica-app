import { Module } from '@nestjs/common';
import { CheckinsModule } from '../checkins/checkins.module.js';
import { KioskGateway } from './kiosk.gateway.js';
import { LiveGateway } from './live.gateway.js';
import { StaffGateway } from './staff.gateway.js';

/** WebSocket gateways (socket.io, path /ws): live seats, kiosk tablets, staff rosters. */
@Module({
  imports: [CheckinsModule],
  providers: [LiveGateway, KioskGateway, StaffGateway],
})
export class RealtimeModule {}
