import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  clientBookingSchema,
  clientDetailSchema,
  clientListQuerySchema,
  clientNoteSchema,
  clientPageSchema,
  createClientSchema,
  createNoteSchema,
  mergeClientsSchema,
  mergeResultSchema,
  orderSchema,
  updateClientSchema,
  type ClientListQuery,
  type CreateClient,
  type UpdateClient,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodQuery, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { ClientsAdminService } from './clients-admin.service.js';

@ApiTags('admin-clients')
@ApiBearerAuth()
@Controller('admin')
export class ClientsAdminController {
  constructor(@Inject(ClientsAdminService) private readonly clients: ClientsAdminService) {}

  @Get('clients')
  @Roles('admin')
  @ApiZodQuery(clientListQuerySchema)
  @ApiZodResponse(clientPageSchema)
  list(@Query(zp(clientListQuerySchema)) q: ClientListQuery) {
    return this.clients.list(q);
  }

  @Post('clients')
  @Roles('admin')
  @ApiZodBody(createClientSchema)
  @ApiZodResponse(clientDetailSchema, 201)
  create(@Body(zp(createClientSchema)) body: CreateClient, @CurrentUser() user: AuthUser) {
    return this.clients.create(body, user.id);
  }

  @Get('clients/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodResponse(clientDetailSchema)
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.detail(id);
  }

  @Patch('clients/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodBody(updateClientSchema)
  @ApiZodResponse(clientDetailSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(updateClientSchema)) body: UpdateClient,
    @CurrentUser() user: AuthUser,
  ) {
    return this.clients.update(id, body, user.id);
  }

  @Get('clients/:id/bookings')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodResponse(clientBookingSchema.array())
  bookings(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.bookings(id);
  }

  @Get('clients/:id/orders')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodResponse(orderSchema.array())
  orders(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.orders(id);
  }

  @Post('clients/:id/notes')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodBody(createNoteSchema)
  @ApiZodResponse(clientNoteSchema, 201)
  addNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(createNoteSchema)) body: z.infer<typeof createNoteSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.clients.addNote(id, body.body, user.id);
  }

  @Delete('notes/:id')
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(204)
  async deleteNote(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.clients.deleteNote(id, user.id);
  }

  /** Merge `duplicateId` into this card. Cannot be undone. */
  @Post('clients/:id/merge')
  @Roles('admin')
  @ApiIdParam()
  @HttpCode(200)
  @ApiZodBody(mergeClientsSchema)
  @ApiZodResponse(mergeResultSchema)
  merge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(mergeClientsSchema)) body: z.infer<typeof mergeClientsSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.clients.merge(id, body.duplicateId, body.comment, user.id);
  }
}
