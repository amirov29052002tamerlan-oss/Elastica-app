import { Global, Module } from '@nestjs/common';
import { AuditController } from '../audit/audit.controller.js';
import { AuditService } from '../audit/audit.service.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

@Global()
@Module({
  controllers: [SettingsController, AuditController],
  providers: [SettingsService, AuditService],
  exports: [SettingsService, AuditService],
})
export class SettingsModule {}
