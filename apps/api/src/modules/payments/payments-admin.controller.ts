import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  adminOrderDetailSchema,
  adminOrdersPageSchema,
  type AdminOrdersQuery,
  adminOrdersQuerySchema,
  confirmOrderSchema,
  type RefundOrder,
  refundOrderSchema,
  refundResultSchema,
  reviewCountSchema,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodQuery, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { PaymentsAdminService } from './payments-admin.service.js';

@ApiTags('admin-payments')
@ApiBearerAuth()
@Controller('admin')
export class PaymentsAdminController {
  constructor(@Inject(PaymentsAdminService) private readonly payments: PaymentsAdminService) {}

  @Get('orders')
  @Roles('admin')
  @ApiZodQuery(adminOrdersQuerySchema)
  @ApiZodResponse(adminOrdersPageSchema)
  list(@Query(zp(adminOrdersQuerySchema)) q: AdminOrdersQuery) {
    return this.payments.list(q);
  }

  /** Badge in the menu: orders waiting for a person. */
  @Get('orders/review-count')
  @Roles('admin')
  @ApiZodResponse(reviewCountSchema)
  reviewCount() {
    return this.payments.reviewCount();
  }

  @Get('orders/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodResponse(adminOrderDetailSchema)
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.detail(id);
  }

  /** «Оплачено»: the payment was found in Kaspi Pay (manual mode). */
  @Post('orders/:id/confirm')
  @Roles('admin')
  @HttpCode(200)
  @ApiIdParam()
  @ApiZodBody(confirmOrderSchema)
  @ApiZodResponse(adminOrderDetailSchema)
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(confirmOrderSchema)) body: z.infer<typeof confirmOrderSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payments.confirm(id, body.comment, user.id);
  }

  @Post('orders/:id/resolve-review')
  @Roles('admin')
  @HttpCode(200)
  @ApiIdParam()
  @ApiZodBody(confirmOrderSchema)
  @ApiZodResponse(adminOrderDetailSchema)
  resolveReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(confirmOrderSchema)) body: z.infer<typeof confirmOrderSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payments.resolveReview(id, body.comment, user.id);
  }

  /** Refund: owner only. Closes the membership and cancels its future bookings. */
  @Post('orders/:id/refund')
  @Roles('owner')
  @HttpCode(200)
  @ApiIdParam()
  @ApiZodBody(refundOrderSchema)
  @ApiZodResponse(refundResultSchema)
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(refundOrderSchema)) body: RefundOrder,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payments.refund(id, body, user.id);
  }
}
