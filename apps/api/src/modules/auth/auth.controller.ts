import { Body, Controller, Get, HttpCode, Inject, Ip, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  authTokensSchema,
  goalSchema,
  meSchema,
  otpRequestResultSchema,
  otpRequestSchema,
  otpVerifySchema,
  refreshSchema,
  updateMeSchema,
  type OtpRequest,
  type OtpVerify,
  type UpdateMe,
} from '@elastica/shared';
import { type AuthUser, CurrentUser, Public } from '../../common/auth/auth-user.js';
import { ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { AuthService } from './auth.service.js';

@ApiTags('auth')
@Controller()
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Post('auth/otp/request')
  @HttpCode(200)
  @ApiZodBody(otpRequestSchema)
  @ApiZodResponse(otpRequestResultSchema)
  request(@Body(zp(otpRequestSchema)) body: OtpRequest, @Ip() ip: string) {
    return this.auth.requestCode(body.phone, ip);
  }

  @Public()
  @Post('auth/otp/verify')
  @HttpCode(200)
  @ApiZodBody(otpVerifySchema)
  @ApiZodResponse(authTokensSchema)
  verify(@Body(zp(otpVerifySchema)) body: OtpVerify) {
    return this.auth.verifyCode(body.phone, body.code);
  }

  @Public()
  @Post('auth/refresh')
  @HttpCode(200)
  @ApiZodBody(refreshSchema)
  @ApiZodResponse(authTokensSchema)
  refresh(@Body(zp(refreshSchema)) body: { refreshToken: string }) {
    return this.auth.refresh(body.refreshToken);
  }

  @Public()
  @Post('auth/logout')
  @HttpCode(204)
  @ApiZodBody(refreshSchema)
  async logout(@Body(zp(refreshSchema)) body: { refreshToken: string }) {
    await this.auth.logout(body.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiZodResponse(meSchema)
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Patch('me')
  @ApiBearerAuth()
  @ApiZodBody(updateMeSchema)
  @ApiZodResponse(meSchema)
  updateMe(@CurrentUser() user: AuthUser, @Body(zp(updateMeSchema)) body: UpdateMe) {
    return this.auth.updateMe(user.id, body);
  }

  @Public()
  @Get('goals')
  @ApiZodResponse(goalSchema.array())
  goals() {
    return this.auth.listGoals();
  }
}
