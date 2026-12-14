import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  LEGAL_KINDS,
  appConfigSchema,
  bannerSchema,
  classTypeSchema,
  legalDocumentSchema,
  trainerSchema,
  uuidSchema,
} from '@elastica/shared';
import { z } from 'zod';
import { Public } from '../../common/auth/auth-user.js';
import { ApiZodResponse, zp } from '../../common/zod/zod.js';
import { ContentService } from './content.service.js';

@ApiTags('content')
@Controller()
export class ContentController {
  constructor(@Inject(ContentService) private readonly content: ContentService) {}

  @Public()
  @Get('app-config')
  @ApiZodResponse(appConfigSchema)
  appConfig() {
    return this.content.appConfig();
  }

  @Public()
  @Get('legal/:kind')
  @ApiParam({ name: 'kind', enum: LEGAL_KINDS })
  @ApiZodResponse(legalDocumentSchema)
  legal(@Param('kind', zp(z.enum(LEGAL_KINDS))) kind: string) {
    return this.content.legal(kind);
  }

  @Public()
  @Get('banners')
  @ApiQuery({ name: 'branchId', required: false, schema: { type: 'string', format: 'uuid' } })
  @ApiZodResponse(bannerSchema.array())
  banners(@Query('branchId', zp(uuidSchema.optional())) branchId?: string) {
    return this.content.banners(branchId);
  }

  @Public()
  @Get('class-types')
  @ApiZodResponse(classTypeSchema.array())
  classTypes() {
    return this.content.classTypes();
  }

  @Public()
  @Get('trainers')
  @ApiZodResponse(trainerSchema.array())
  trainers() {
    return this.content.trainers();
  }
}
