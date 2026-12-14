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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  cancelSessionSchema,
  createSessionSchema,
  createTemplateSchema,
  sessionDetailSchema,
  sessionListQuerySchema,
  sessionSchema,
  templateSchema,
  updateSessionSchema,
  updateTemplateSchema,
  type CreateSession,
  type CreateTemplate,
  type SessionListQuery,
  type UpdateSession,
} from '@elastica/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodQuery, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { ScheduleService } from './schedule.service.js';

@ApiTags('schedule')
@ApiBearerAuth()
@Controller()
export class ScheduleController {
  constructor(@Inject(ScheduleService) private readonly schedule: ScheduleService) {}

  @Public()
  @Get('sessions')
  @ApiZodQuery(sessionListQuerySchema)
  @ApiZodResponse(sessionSchema.array())
  list(@Query(zp(sessionListQuerySchema)) q: SessionListQuery, @CurrentUser() user?: AuthUser) {
    return this.schedule.list(q, user?.id);
  }

  @Public()
  @Get('sessions/:id')
  @ApiIdParam()
  @ApiZodResponse(sessionDetailSchema)
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user?: AuthUser) {
    return this.schedule.detail(id, user?.id);
  }

  @Post('sessions')
  @Roles('admin')
  @ApiZodBody(createSessionSchema)
  @ApiZodResponse(sessionSchema, 201)
  create(@Body(zp(createSessionSchema)) body: CreateSession, @CurrentUser() user: AuthUser) {
    return this.schedule.create(body, user.id);
  }

  @Patch('sessions/:id')
  @ApiIdParam()
  @Roles('admin')
  @ApiZodBody(updateSessionSchema)
  @ApiZodResponse(sessionSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(updateSessionSchema)) body: UpdateSession,
    @CurrentUser() user: AuthUser,
  ) {
    return this.schedule.update(id, body, user.id);
  }

  @Post('sessions/:id/cancel')
  @ApiIdParam()
  @HttpCode(200)
  @Roles('admin')
  @ApiZodBody(cancelSessionSchema)
  @ApiZodResponse(z.object({ cancelledBookings: z.number().int() }))
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(cancelSessionSchema)) body: { reason: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.schedule.cancel(id, body.reason, user.id);
  }

  @Get('schedule-templates')
  @Roles('admin')
  @ApiZodResponse(templateSchema.array())
  templates() {
    return this.schedule.listTemplates();
  }

  @Post('schedule-templates')
  @Roles('admin')
  @ApiZodBody(createTemplateSchema)
  @ApiZodResponse(templateSchema.array(), 201)
  createTemplates(
    @Body(zp(createTemplateSchema)) body: CreateTemplate,
    @CurrentUser() user: AuthUser,
  ) {
    return this.schedule.createTemplates(body, user.id);
  }

  @Patch('schedule-templates/:id')
  @ApiIdParam()
  @Roles('admin')
  @ApiZodBody(updateTemplateSchema)
  @ApiZodResponse(templateSchema)
  updateTemplate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(updateTemplateSchema)) body: z.infer<typeof updateTemplateSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.schedule.updateTemplate(id, body, user.id);
  }
}
