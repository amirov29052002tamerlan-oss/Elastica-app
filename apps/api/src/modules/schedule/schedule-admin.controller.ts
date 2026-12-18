import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  adminSessionSchema,
  adminSessionsQuerySchema,
  copyWeekResultSchema,
  copyWeekSchema,
  createTemplateSchema,
  templatePreviewSchema,
  type AdminSessionsQuery,
  type CopyWeek,
  type CreateTemplate,
} from '@elastica/shared';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiZodBody, ApiZodQuery, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { ScheduleAdminService } from './schedule-admin.service.js';

@ApiTags('admin-schedule')
@ApiBearerAuth()
@Controller('admin')
export class ScheduleAdminController {
  constructor(@Inject(ScheduleAdminService) private readonly schedule: ScheduleAdminService) {}

  /** Week grid for admins; the trainer cabinet gets only the trainer's own sessions. */
  @Get('sessions')
  @Roles('trainer', 'admin')
  @ApiZodQuery(adminSessionsQuerySchema)
  @ApiZodResponse(adminSessionSchema.array())
  sessions(
    @Query(zp(adminSessionsQuerySchema)) q: AdminSessionsQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.schedule.list(q, user);
  }

  @Post('schedule-templates/preview')
  @HttpCode(200)
  @Roles('admin')
  @ApiZodBody(createTemplateSchema)
  @ApiZodResponse(templatePreviewSchema)
  preview(@Body(zp(createTemplateSchema)) body: CreateTemplate) {
    return this.schedule.previewTemplate(body);
  }

  @Post('schedule/copy-week')
  @HttpCode(200)
  @Roles('admin')
  @ApiZodBody(copyWeekSchema)
  @ApiZodResponse(copyWeekResultSchema)
  copyWeek(@Body(zp(copyWeekSchema)) body: CopyWeek, @CurrentUser() user: AuthUser) {
    return this.schedule.copyWeek(body, user.id);
  }
}
