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
import {
  BOOKING_STATUSES,
  checkinResultSchema,
  checkinScanSchema,
  type CheckinScan,
  manualCheckinSchema,
  type ManualCheckin,
  qrTokenSchema,
  rosterSchema,
  undoCheckinSchema,
  type UndoCheckin,
} from '@elastica/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { CheckinsService } from './checkins.service.js';

const undoResultSchema = z
  .object({ bookingId: z.uuid(), status: z.enum(BOOKING_STATUSES) })
  .meta({ id: 'UndoCheckinResult' });

@ApiTags('checkins')
@ApiBearerAuth()
@Controller()
export class CheckinsController {
  constructor(@Inject(CheckinsService) private readonly checkins: CheckinsService) {}

  /** The client scanned the QR on the kiosk. */
  @Post('checkins/scan')
  @HttpCode(200)
  @ApiZodBody(checkinScanSchema)
  @ApiZodResponse(checkinResultSchema)
  scan(@Body(zp(checkinScanSchema)) body: CheckinScan, @CurrentUser() user: AuthUser) {
    return this.checkins.scan(user.id, body);
  }

  /** Personal rotating QR (studio setting checkin_mode = client_qr). */
  @Get('me/checkin-qr')
  @ApiZodResponse(qrTokenSchema)
  myQr(@CurrentUser() user: AuthUser) {
    return this.checkins.clientQr(user.id);
  }

  @Post('bookings/:id/checkin')
  @Roles('trainer', 'admin')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(manualCheckinSchema)
  @ApiZodResponse(checkinResultSchema)
  manual(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(manualCheckinSchema)) body: ManualCheckin,
    @CurrentUser() user: AuthUser,
  ) {
    return this.checkins.manual(user, id, body.reason);
  }

  @Post('bookings/:id/checkin/undo')
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(undoCheckinSchema)
  @ApiZodResponse(undoResultSchema)
  undo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(undoCheckinSchema)) body: UndoCheckin,
    @CurrentUser() user: AuthUser,
  ) {
    return this.checkins.undo(user.id, id, body.reason);
  }

  @Get('sessions/:id/roster')
  @Roles('trainer', 'admin')
  @ApiIdParam()
  @ApiZodResponse(rosterSchema)
  roster(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.checkins.roster(user, id);
  }
}
