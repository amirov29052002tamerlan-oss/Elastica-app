import { Module } from '@nestjs/common';
import { DirectoryController } from './directory.controller.js';
import { DirectoryService } from './directory.service.js';
import { StaffService } from './staff.service.js';

/** Directories of the studio and staff roles (stage 4). */
@Module({
  controllers: [DirectoryController],
  providers: [DirectoryService, StaffService],
})
export class StaffModule {}
