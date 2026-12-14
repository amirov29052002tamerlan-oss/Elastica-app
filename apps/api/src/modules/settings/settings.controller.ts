import { Body, Controller, Get, Inject, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { settingsPatchSchema, settingsSchema, uuidSchema } from '@elastica/shared';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { SettingsService } from './settings.service.js';

const BranchQuery = () =>
  ApiQuery({ name: 'branchId', required: false, schema: { type: 'string', format: 'uuid' } });

const settingsDoc = settingsSchema.meta({ id: 'Settings' });
const settingsPatchDoc = settingsSchema.partial().meta({ id: 'SettingsPatch' });

@ApiTags('settings')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  @Get()
  @Roles('admin')
  @BranchQuery()
  @ApiZodResponse(settingsDoc)
  get(@Query('branchId', zp(uuidSchema.optional())) branchId?: string) {
    return this.settings.get(branchId);
  }

  @Patch()
  @Roles('owner')
  @BranchQuery()
  @ApiZodBody(settingsPatchDoc)
  @ApiZodResponse(settingsDoc)
  update(
    @Body(zp(settingsPatchSchema)) body: Record<string, unknown>,
    @CurrentUser() user: AuthUser,
    @Query('branchId', zp(uuidSchema.optional())) branchId?: string,
  ) {
    return this.settings.update(body, user.id, branchId ?? null);
  }
}
