import { Module } from '@nestjs/common';
import { SalesController } from './sales.controller.js';
import { SalesService } from './sales.service.js';

// Stage 4: sales at the front desk. Online payments (Kaspi) arrive in stage 5.
@Module({
  controllers: [SalesController],
  providers: [SalesService],
})
export class PaymentsModule {}
