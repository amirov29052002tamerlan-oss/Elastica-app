import { Global, Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';
import { ExpoPushSender } from './expo-push-sender.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { MockPushSender, PushSender } from './push-sender.js';
import { ReceiptsService } from './receipts.service.js';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    ReceiptsService,
    {
      provide: PushSender,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.PUSH_PROVIDER === 'expo'
          ? new ExpoPushSender({ baseUrl: env.EXPO_PUSH_URL, accessToken: env.EXPO_ACCESS_TOKEN })
          : new MockPushSender(),
    },
  ],
  exports: [NotificationsService, PushSender, ReceiptsService],
})
export class NotificationsModule {}
