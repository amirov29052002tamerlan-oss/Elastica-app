import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  checkinResultSchema,
  createKioskDeviceSchema,
  type CreateKioskDevice,
  kioskCheckinSchema,
  kioskDeviceSchema,
  kioskInfoSchema,
  type KioskPair,
  kioskPairingCodeSchema,
  kioskPairResultSchema,
  kioskPairSchema,
  qrTokenSchema,
  staffScanSchema,
  type StaffScan,
} from '@elastica/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { CheckinsService } from './checkins.service.js';
import { CurrentKiosk, KioskAuth } from './kiosk.guard.js';
import { type AuthKiosk, KioskService } from './kiosk.service.js';

const revokeSchema = z
  .object({ reason: z.string().max(500).optional() })
  .meta({ id: 'RevokeKioskDevice' });

/** Kiosk tablets: managed by admins, used by the tablet with its own token. */
@ApiTags('kiosk')
@Controller()
export class KioskController {
  constructor(
    @Inject(KioskService) private readonly kiosks: KioskService,
    @Inject(CheckinsService) private readonly checkins: CheckinsService,
  ) {}

  // ---------- admin ----------

  @Post('kiosk-devices')
  @ApiBearerAuth()
  @Roles('admin')
  @ApiZodBody(createKioskDeviceSchema)
  @ApiZodResponse(kioskPairingCodeSchema, 201)
  create(
    @Body(zp(createKioskDeviceSchema)) body: CreateKioskDevice,
    @CurrentUser() user: AuthUser,
  ) {
    return this.kiosks.create(user.id, body);
  }

  @Get('kiosk-devices')
  @ApiBearerAuth()
  @Roles('admin')
  @ApiQuery({ name: 'branchId', required: false, schema: { type: 'string', format: 'uuid' } })
  @ApiZodResponse(kioskDeviceSchema.array())
  list(@Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string) {
    return this.kiosks.list(branchId);
  }

  @Post('kiosk-devices/:id/pairing-code')
  @ApiBearerAuth()
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodResponse(kioskPairingCodeSchema)
  pairingCode(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.kiosks.newPairingCode(user.id, id);
  }

  @Post('kiosk-devices/:id/revoke')
  @ApiBearerAuth()
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(revokeSchema)
  @ApiZodResponse(kioskDeviceSchema)
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(revokeSchema)) body: z.infer<typeof revokeSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.kiosks.revoke(user.id, id, body.reason);
  }

  // ---------- tablet ----------

  @Post('kiosk/pair')
  @Public()
  @HttpCode(200)
  @ApiZodBody(kioskPairSchema)
  @ApiZodResponse(kioskPairResultSchema)
  pair(@Body(zp(kioskPairSchema)) body: KioskPair, @Ip() ip: string) {
    return this.kiosks.pair(body.code, ip);
  }

  @Get('kiosk/me')
  @KioskAuth()
  @ApiZodResponse(kioskInfoSchema)
  me(@CurrentKiosk() kiosk: AuthKiosk) {
    return this.kiosks.info(kiosk);
  }

  @Get('kiosk/qr')
  @KioskAuth()
  @ApiZodResponse(qrTokenSchema)
  qr(@CurrentKiosk() kiosk: AuthKiosk) {
    return this.kiosks.issueQr(kiosk);
  }

  @Get('kiosk/checkins')
  @KioskAuth()
  @ApiZodResponse(kioskCheckinSchema.array())
  feed(@CurrentKiosk() kiosk: AuthKiosk) {
    return this.kiosks.feed(kiosk);
  }

  @Post('kiosk/scan')
  @KioskAuth()
  @HttpCode(200)
  @ApiZodBody(staffScanSchema)
  @ApiZodResponse(checkinResultSchema)
  staffScan(@Body(zp(staffScanSchema)) body: StaffScan, @CurrentKiosk() kiosk: AuthKiosk) {
    return this.checkins.staffScan(kiosk, body.token);
  }
}
