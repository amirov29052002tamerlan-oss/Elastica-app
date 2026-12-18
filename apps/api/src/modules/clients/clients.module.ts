import { Module } from '@nestjs/common';
import { ClientsAdminController } from './clients-admin.controller.js';
import { ClientsAdminService } from './clients-admin.service.js';
import { ClientsController } from './clients.controller.js';
import { ClientsService } from './clients.service.js';

@Module({
  controllers: [ClientsController, ClientsAdminController],
  providers: [ClientsService, ClientsAdminService],
  exports: [ClientsAdminService],
})
export class ClientsModule {}
