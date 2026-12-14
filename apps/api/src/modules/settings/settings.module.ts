import { Global, Module } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

@Global()
@Module({
  controllers: [SettingsController],
  providers: [SettingsService, AuditService],
  exports: [SettingsService, AuditService],
})
export class SettingsModule {}
