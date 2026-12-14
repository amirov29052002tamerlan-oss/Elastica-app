import { Global, Module } from '@nestjs/common';
import { LedgerService } from './ledger.service.js';
import { MembershipsController } from './memberships.controller.js';
import { MembershipsService } from './memberships.service.js';

@Global()
@Module({
  controllers: [MembershipsController],
  providers: [MembershipsService, LedgerService],
  exports: [MembershipsService, LedgerService],
})
export class MembershipsModule {}
