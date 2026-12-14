import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  bookingSchema,
  cancelBookingSchema,
  createBookingSchema,
  myBookingSchema,
  myBookingsQuerySchema,
  type CancelBooking,
  type CreateBooking,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser, isStaff } from '../../common/auth/auth-user.js';
import { AppException } from '../../common/errors/app-exception.js';
import { ApiIdParam, ApiZodBody, ApiZodQuery, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { BookingsService } from './bookings.service.js';

@ApiTags('bookings')
@ApiBearerAuth()
@Controller()
export class BookingsController {
  constructor(@Inject(BookingsService) private readonly bookings: BookingsService) {}

  @Post('bookings')
  @ApiZodBody(createBookingSchema)
  @ApiZodResponse(bookingSchema, 201)
  book(@Body(zp(createBookingSchema)) body: CreateBooking, @CurrentUser() user: AuthUser) {
    const forOther = body.userId && body.userId !== user.id;
    if (forOther && !isStaff(user)) {
      throw new AppException('FORBIDDEN', 'Only staff can book for a client', HttpStatus.FORBIDDEN);
    }
    return this.bookings.book({
      userId: body.userId ?? user.id,
      sessionId: body.sessionId,
      source: forOther ? 'admin' : 'app',
      actorId: user.id,
    });
  }

  @Post('bookings/:id/cancel')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(cancelBookingSchema)
  @ApiZodResponse(bookingSchema)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(cancelBookingSchema)) body: CancelBooking,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bookings.cancel(id, { id: user.id, staff: isStaff(user) }, body);
  }

  @Get('me/bookings')
  @ApiZodQuery(myBookingsQuerySchema)
  @ApiZodResponse(myBookingSchema.array())
  mine(
    @Query(zp(myBookingsQuerySchema)) q: z.infer<typeof myBookingsQuerySchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bookings.myBookings(user.id, q.scope, q.limit);
  }
}
