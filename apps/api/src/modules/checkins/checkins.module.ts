import { Module } from '@nestjs/common';
import { CheckinEvents } from './checkin-events.js';
import { CheckinsController } from './checkins.controller.js';
import { CheckinsService } from './checkins.service.js';
import { KioskController } from './kiosk.controller.js';
import { KioskGuard } from './kiosk.guard.js';
import { KioskService } from './kiosk.service.js';
import { QrSecretsService } from './qr-secrets.service.js';

/** QR check-in, kiosk tablets and group rosters (stage 2). */
@Module({
  controllers: [CheckinsController, KioskController],
  providers: [CheckinsService, KioskService, KioskGuard, QrSecretsService, CheckinEvents],
  exports: [CheckinsService, KioskService, CheckinEvents],
})
export class CheckinsModule {}
