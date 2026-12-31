import { Module } from '@nestjs/common';
import { ClientsAdminController } from './clients-admin.controller.js';
import { ClientsAdminService } from './clients-admin.service.js';
import { AccountController, ClientsController } from './clients.controller.js';
import { ClientsService } from './clients.service.js';

@Module({
  controllers: [AccountController, ClientsController, ClientsAdminController],
  providers: [ClientsService, ClientsAdminService],
  exports: [ClientsAdminService],
})
export class ClientsModule {}
