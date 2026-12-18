import { Global, Module } from '@nestjs/common';
import { LedgerService } from './ledger.service.js';
import { MembershipsAdminController } from './memberships-admin.controller.js';
import { MembershipsAdminService } from './memberships-admin.service.js';
import { MembershipsController } from './memberships.controller.js';
import { MembershipsService } from './memberships.service.js';

@Global()
@Module({
  controllers: [MembershipsController, MembershipsAdminController],
  providers: [MembershipsService, MembershipsAdminService, LedgerService],
  exports: [MembershipsService, LedgerService],
})
export class MembershipsModule {}
