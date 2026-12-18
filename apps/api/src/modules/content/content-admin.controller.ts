import {
  Body,
  Controller,
  Delete,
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
  adminBannerSchema,
  bannerInputSchema,
  bannerPatchSchema,
  legalVersionSchema,
  publishLegalSchema,
  uploadRequestSchema,
  uploadTicketSchema,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { ContentAdminService } from './content-admin.service.js';

@ApiTags('admin-content')
@ApiBearerAuth()
@Controller('admin')
export class ContentAdminController {
  constructor(@Inject(ContentAdminService) private readonly content: ContentAdminService) {}

  @Get('banners')
  @Roles('admin')
  @ApiZodResponse(adminBannerSchema.array())
  banners() {
    return this.content.banners();
  }

  @Post('banners')
  @Roles('admin')
  @ApiZodBody(bannerInputSchema)
  @ApiZodResponse(adminBannerSchema, 201)
  createBanner(
    @Body(zp(bannerInputSchema)) body: z.infer<typeof bannerInputSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.content.createBanner(body, user.id);
  }

  @Patch('banners/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodBody(bannerPatchSchema)
  @ApiZodResponse(adminBannerSchema)
  updateBanner(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(bannerPatchSchema)) body: z.infer<typeof bannerPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.content.updateBanner(id, body, user.id);
  }

  @Delete('banners/:id')
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(204)
  async deleteBanner(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.content.deleteBanner(id, user.id);
  }

  @Get('legal')
  @Roles('admin')
  @ApiZodResponse(legalVersionSchema.array())
  legal() {
    return this.content.legalVersions();
  }

  /** Publishes a new version of studio rules, privacy policy, offer or the PD consent text. */
  @Post('legal')
  @Roles('owner')
  @ApiZodBody(publishLegalSchema)
  @ApiZodResponse(legalVersionSchema, 201)
  publishLegal(
    @Body(zp(publishLegalSchema)) body: z.infer<typeof publishLegalSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.content.publishLegal(body.kind, body.bodyRu, body.bodyKk, user.id);
  }

  @Post('uploads')
  @Roles('admin')
  @HttpCode(200)
  @ApiZodBody(uploadRequestSchema)
  @ApiZodResponse(uploadTicketSchema)
  upload(@Body(zp(uploadRequestSchema)) body: z.infer<typeof uploadRequestSchema>) {
    return this.content.uploadTicket(body);
  }
}
