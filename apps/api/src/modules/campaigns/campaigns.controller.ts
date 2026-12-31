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
  audienceQuerySchema,
  audienceSchema,
  type CampaignInput,
  campaignInputSchema,
  campaignSchema,
  scheduleCampaignSchema,
  testCampaignResultSchema,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { CampaignsService } from './campaigns.service.js';

@ApiTags('admin-campaigns')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/campaigns')
export class CampaignsController {
  constructor(@Inject(CampaignsService) private readonly campaigns: CampaignsService) {}

  @Get()
  @ApiZodResponse(campaignSchema.array())
  list() {
    return this.campaigns.list();
  }

  /** How many clients a segment has now, how many agreed and how many have a device. */
  @Post('audience')
  @HttpCode(200)
  @ApiZodBody(audienceQuerySchema)
  @ApiZodResponse(audienceSchema)
  audience(@Body(zp(audienceQuerySchema)) body: z.infer<typeof audienceQuerySchema>) {
    return this.campaigns.audience(body.segment, body.branchId);
  }

  @Get(':id')
  @ApiIdParam()
  @ApiZodResponse(campaignSchema)
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaigns.get(id);
  }

  @Post()
  @ApiZodBody(campaignInputSchema)
  @ApiZodResponse(campaignSchema, 201)
  create(@Body(zp(campaignInputSchema)) body: CampaignInput, @CurrentUser() user: AuthUser) {
    return this.campaigns.create(body, user.id);
  }

  @Patch(':id')
  @ApiIdParam()
  @ApiZodBody(campaignInputSchema)
  @ApiZodResponse(campaignSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(campaignInputSchema)) body: CampaignInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.campaigns.update(id, body, user.id);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiIdParam()
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.campaigns.remove(id, user.id);
  }

  @Post(':id/send')
  @HttpCode(200)
  @ApiIdParam()
  @ApiZodResponse(campaignSchema)
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.campaigns.schedule(id, null, user.id);
  }

  @Post(':id/schedule')
  @HttpCode(200)
  @ApiIdParam()
  @ApiZodBody(scheduleCampaignSchema)
  @ApiZodResponse(campaignSchema)
  schedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(scheduleCampaignSchema)) body: z.infer<typeof scheduleCampaignSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.campaigns.schedule(id, new Date(body.at), user.id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiIdParam()
  @ApiZodResponse(campaignSchema)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.campaigns.cancel(id, user.id);
  }

  @Post(':id/test')
  @HttpCode(200)
  @ApiIdParam()
  @ApiZodResponse(testCampaignResultSchema)
  test(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.campaigns.test(id, user.id);
  }
}
