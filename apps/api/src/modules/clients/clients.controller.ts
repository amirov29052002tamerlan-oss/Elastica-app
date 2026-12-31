import { Body, Controller, Delete, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  type DeleteAccountByCode,
  deleteAccountByCodeSchema,
  visitStatsSchema,
} from '@elastica/shared';
import { type AuthUser, CurrentUser, Public } from '../../common/auth/auth-user.js';
import { ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { ClientsService } from './clients.service.js';

@ApiTags('clients')
@ApiBearerAuth()
@Controller('me')
export class ClientsController {
  constructor(@Inject(ClientsService) private readonly clients: ClientsService) {}

  @Get('stats')
  @ApiZodResponse(visitStatsSchema)
  stats(@CurrentUser() user: AuthUser) {
    return this.clients.stats(user.id);
  }

  /** Deletes (anonymizes) the account. Financial records stay. */
  @Delete()
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser) {
    await this.clients.deleteAccount(user.id);
  }
}

/** Deletion from the public web page: the same rules as in the app, the phone code instead of a session. */
@ApiTags('clients')
@Controller('account')
export class AccountController {
  constructor(@Inject(ClientsService) private readonly clients: ClientsService) {}

  @Public()
  @Post('delete')
  @HttpCode(204)
  @ApiZodBody(deleteAccountByCodeSchema)
  async removeByCode(@Body(zp(deleteAccountByCodeSchema)) body: DeleteAccountByCode) {
    await this.clients.deleteAccountByCode(body.phone, body.code);
  }
}
