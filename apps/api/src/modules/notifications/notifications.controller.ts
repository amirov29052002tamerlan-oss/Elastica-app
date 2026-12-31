import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { notificationSchema, pushTokenSchema, unreadCountSchema } from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('me')
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  @Get('notifications')
  @ApiZodResponse(notificationSchema.array())
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.list(user.id);
  }

  @Get('notifications/unread-count')
  @ApiZodResponse(unreadCountSchema)
  async unread(@CurrentUser() user: AuthUser) {
    return { count: await this.notifications.unreadCount(user.id) };
  }

  @Post('notifications/read-all')
  @HttpCode(204)
  async readAll(@CurrentUser() user: AuthUser) {
    await this.notifications.markAllRead(user.id);
  }

  @Post('notifications/:id/read')
  @ApiIdParam()
  @HttpCode(204)
  async read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.notifications.markRead(user.id, id);
  }

  @Post('push-tokens')
  @HttpCode(204)
  @ApiZodBody(pushTokenSchema)
  async registerToken(
    @CurrentUser() user: AuthUser,
    @Body(zp(pushTokenSchema)) body: z.infer<typeof pushTokenSchema>,
  ) {
    await this.notifications.registerPushToken(user.id, body.token, body.platform);
  }
}
