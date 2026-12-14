import { Global, Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { MockPushSender, PushSender } from './push-sender.js';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, { provide: PushSender, useClass: MockPushSender }],
  exports: [NotificationsService, PushSender],
})
export class NotificationsModule {}
