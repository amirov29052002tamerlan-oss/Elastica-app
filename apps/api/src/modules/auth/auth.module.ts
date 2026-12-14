import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard, RolesGuard } from '../../common/auth/guards.js';
import { ENV, type Env } from '../../config/env.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { MockOtpSender, OtpSender } from './otp-sender.js';
import { OtpService } from './otp.service.js';
import { TokensService } from './tokens.service.js';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      global: true,
      inject: [ENV],
      useFactory: (env: Env) => ({
        secret: env.JWT_ACCESS_SECRET,
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    OtpService,
    TokensService,
    {
      provide: OtpSender,
      inject: [ENV],
      useFactory: (env: Env) => {
        // TODO(stage 3): SMS / WhatsApp gateway, chosen with the studio.
        if (env.OTP_PROVIDER !== 'mock') {
          throw new Error(`OTP_PROVIDER=${env.OTP_PROVIDER} is not implemented yet; use mock`);
        }
        if (env.NODE_ENV === 'production' && !env.OTP_ALLOW_MOCK_IN_PRODUCTION) {
          throw new Error('OTP_PROVIDER=mock is not allowed in production');
        }
        return new MockOtpSender();
      },
    },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService, TokensService, OtpSender],
})
export class AuthModule {}
