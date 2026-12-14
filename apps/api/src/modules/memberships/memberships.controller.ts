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
  freezeSchema,
  issueMembershipSchema,
  ledgerEntrySchema,
  manualAdjustSchema,
  membershipSchema,
  membershipTypeSchema,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser, isStaff, Public } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { MembershipsService } from './memberships.service.js';

@ApiTags('memberships')
@ApiBearerAuth()
@Controller()
export class MembershipsController {
  constructor(@Inject(MembershipsService) private readonly memberships: MembershipsService) {}

  @Public()
  @Get('membership-types')
  @ApiZodResponse(membershipTypeSchema.array())
  catalog() {
    return this.memberships.catalog();
  }

  @Get('me/memberships')
  @ApiZodResponse(membershipSchema.array())
  mine(@CurrentUser() user: AuthUser) {
    return this.memberships.listMine(user.id);
  }

  @Get('memberships/:id/history')
  @ApiIdParam()
  @ApiZodResponse(ledgerEntrySchema.array())
  history(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.memberships.history(user.id, id, isStaff(user));
  }

  @Post('me/memberships/:id/freeze')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(freezeSchema)
  @ApiZodResponse(membershipSchema)
  freeze(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(freezeSchema)) body: z.infer<typeof freezeSchema>,
  ) {
    return this.memberships.freeze(user.id, id, body.days);
  }

  @Post('me/memberships/:id/unfreeze')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodResponse(membershipSchema)
  unfreeze(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.memberships.unfreeze(user.id, id);
  }

  @Post('memberships')
  @Roles('admin')
  @ApiZodBody(issueMembershipSchema)
  @ApiZodResponse(membershipSchema, 201)
  issue(
    @CurrentUser() user: AuthUser,
    @Body(zp(issueMembershipSchema)) body: z.infer<typeof issueMembershipSchema>,
  ) {
    return this.memberships.issueByStaff(user.id, body.userId, body.typeId, body.comment);
  }

  @Post('memberships/:id/adjust')
  @ApiIdParam()
  @HttpCode(200)
  @Roles('admin')
  @ApiZodBody(manualAdjustSchema)
  @ApiZodResponse(membershipSchema)
  adjust(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(manualAdjustSchema)) body: z.infer<typeof manualAdjustSchema>,
  ) {
    return this.memberships.manualAdjust(user.id, id, body.deltaVisits, body.comment);
  }
}
