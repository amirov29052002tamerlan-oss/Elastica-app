import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { clientOrderSchema, type CreateOrder, createOrderSchema } from '@elastica/shared';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { IDEMPOTENCY_HEADER, parseIdempotencyKey } from '../../common/idempotency/idempotency.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { OrdersService } from './orders.service.js';

/** Buying a membership in the app (CLAUDE.md, «Оплата через Kaspi.kz», steps 2 and 5). */
@ApiTags('orders')
@ApiBearerAuth()
@Controller()
export class OrdersController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}

  /**
   * Creates a pending order with the catalog price and returns the payment link. A body with an
   * amount is refused. Send an Idempotency-Key: a repeated tap returns the same order.
   */
  @Post('orders')
  @ApiZodBody(createOrderSchema)
  @ApiZodResponse(clientOrderSchema, 201)
  create(
    @CurrentUser() user: AuthUser,
    @Body(zp(createOrderSchema)) body: CreateOrder,
    @Req() req: { headers: Record<string, string | string[] | undefined> },
  ) {
    const key = parseIdempotencyKey(req.headers[IDEMPOTENCY_HEADER]) ?? undefined;
    return this.orders.create(user.id, body.typeId, key);
  }

  /** Payment history for the profile. */
  @Get('me/orders')
  @ApiZodResponse(clientOrderSchema.array())
  mine(@CurrentUser() user: AuthUser) {
    return this.orders.mine(user.id);
  }

  /** Status for polling while the client pays in Kaspi. */
  @Get('orders/:id')
  @ApiIdParam()
  @ApiZodResponse(clientOrderSchema)
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(user.id, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @ApiIdParam()
  @ApiZodResponse(clientOrderSchema)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.cancel(user.id, id);
  }
}
