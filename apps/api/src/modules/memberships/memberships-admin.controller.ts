import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  adminMembershipTypeSchema,
  commentSchema,
  extendMembershipSchema,
  membershipSchema,
  membershipTypeInputSchema,
  membershipTypePatchSchema,
  reorderSchema,
  staffFreezeSchema,
  type MembershipTypeInput,
  type MembershipTypePatch,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { MembershipsAdminService } from './memberships-admin.service.js';

@ApiTags('admin-memberships')
@ApiBearerAuth()
@Controller('admin')
export class MembershipsAdminController {
  constructor(@Inject(MembershipsAdminService) private readonly svc: MembershipsAdminService) {}

  @Post('memberships/:id/freeze')
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(staffFreezeSchema)
  @ApiZodResponse(membershipSchema)
  freeze(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(staffFreezeSchema)) body: z.infer<typeof staffFreezeSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.freeze(id, body.days, body.comment, user.id);
  }

  @Post('memberships/:id/unfreeze')
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(commentSchema)
  @ApiZodResponse(membershipSchema)
  unfreeze(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(commentSchema)) body: z.infer<typeof commentSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.unfreeze(id, body.comment, user.id);
  }

  @Post('memberships/:id/extend')
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(extendMembershipSchema)
  @ApiZodResponse(membershipSchema)
  extend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(extendMembershipSchema)) body: z.infer<typeof extendMembershipSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.extend(id, body.days, body.comment, user.id);
  }

  @Post('memberships/:id/cancel')
  @Roles('owner')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(commentSchema)
  @ApiZodResponse(membershipSchema)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(commentSchema)) body: z.infer<typeof commentSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.cancel(id, body.comment, user.id);
  }

  // ---------- catalog (admins read it to sell; the owner edits) ----------

  @Get('membership-types')
  @Roles('admin')
  @ApiZodResponse(adminMembershipTypeSchema.array())
  types() {
    return this.svc.types();
  }

  @Post('membership-types')
  @Roles('owner')
  @ApiZodBody(membershipTypeInputSchema)
  @ApiZodResponse(adminMembershipTypeSchema, 201)
  createType(
    @Body(zp(membershipTypeInputSchema)) body: MembershipTypeInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.createType(body, user.id);
  }

  @Patch('membership-types/:id')
  @Roles('owner')
  @ApiIdParam()
  @ApiZodBody(membershipTypePatchSchema)
  @ApiZodResponse(adminMembershipTypeSchema)
  updateType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(membershipTypePatchSchema)) body: MembershipTypePatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.updateType(id, body, user.id);
  }

  @Post('membership-types/reorder')
  @Roles('owner')
  @HttpCode(200)
  @ApiZodBody(reorderSchema)
  @ApiZodResponse(adminMembershipTypeSchema.array())
  reorder(
    @Body(zp(reorderSchema)) body: z.infer<typeof reorderSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.reorder(body.ids, user.id);
  }
}
