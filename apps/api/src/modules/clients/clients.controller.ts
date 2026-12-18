import { Controller, Delete, Get, HttpCode, Inject } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { visitStatsSchema } from '@elastica/shared';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { ApiZodResponse } from '../../common/zod/zod.js';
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
