import { Body, Controller, Inject, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { studioSaleResultSchema, studioSaleSchema, type StudioSale } from '@elastica/shared';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { IDEMPOTENCY_HEADER, parseIdempotencyKey } from '../../common/idempotency/idempotency.js';
import { ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { SalesService } from './sales.service.js';

@ApiTags('admin-sales')
@ApiBearerAuth()
@Controller('admin')
export class SalesController {
  constructor(@Inject(SalesService) private readonly sales: SalesService) {}

  /** Sale at the front desk. Send an Idempotency-Key: a repeated request returns the same sale. */
  @Post('sales')
  @Roles('admin')
  @ApiZodBody(studioSaleSchema)
  @ApiZodResponse(studioSaleResultSchema, 201)
  sell(
    @Body(zp(studioSaleSchema)) body: StudioSale,
    @CurrentUser() user: AuthUser,
    @Req() req: { headers: Record<string, string | string[] | undefined> },
  ) {
    // the header is documented globally for every mutation (see bootstrap)
    const key = parseIdempotencyKey(req.headers[IDEMPOTENCY_HEADER]) ?? undefined;
    return this.sales.sell(body, user.id, key);
  }
}
