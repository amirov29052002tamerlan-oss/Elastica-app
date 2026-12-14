import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { bookingSchema, myWaitlistEntrySchema, waitlistEntrySchema } from '@elastica/shared';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { ApiIdParam, ApiZodResponse } from '../../common/zod/zod.js';
import { WaitlistService } from './waitlist.service.js';

@ApiTags('waitlist')
@ApiBearerAuth()
@Controller()
export class WaitlistController {
  constructor(@Inject(WaitlistService) private readonly waitlist: WaitlistService) {}

  @Post('sessions/:id/waitlist')
  @ApiIdParam()
  @ApiZodResponse(waitlistEntrySchema, 201)
  join(@Param('id', ParseUUIDPipe) sessionId: string, @CurrentUser() user: AuthUser) {
    return this.waitlist.join(user.id, sessionId);
  }

  @Delete('waitlist/:id')
  @ApiIdParam()
  @HttpCode(204)
  async leave(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.waitlist.leave(user.id, id);
  }

  @Post('waitlist/:id/accept')
  @ApiIdParam()
  @ApiZodResponse(bookingSchema, 201)
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.waitlist.accept(user.id, id);
  }

  @Get('me/waitlist')
  @ApiZodResponse(myWaitlistEntrySchema.array())
  mine(@CurrentUser() user: AuthUser) {
    return this.waitlist.mine(user.id);
  }
}
