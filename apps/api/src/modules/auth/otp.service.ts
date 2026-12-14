import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Clock } from '../../common/clock.js';
import { AppException } from '../../common/errors/app-exception.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { OtpSender } from './otp-sender.js';

const HOUR = 60 * 60 * 1000;

/** Phone one-time codes: limits on sending and on attempts come from settings (otp_*). */
@Injectable()
export class OtpService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(OtpSender) private readonly sender: OtpSender,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private hash(phone: string, code: string) {
    return createHmac('sha256', this.env.JWT_REFRESH_SECRET)
      .update(`${phone}:${code}`)
      .digest('hex');
  }

  async request(phone: string) {
    const s = await this.settings.get();
    const now = this.clock.now();
    const recent = await this.prisma.otpCode.findMany({
      where: { phone, createdAt: { gte: new Date(now.getTime() - HOUR) } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const last = recent[0];
    if (last) {
      const waitSec = Math.ceil(
        (last.createdAt.getTime() + s.otp_resend_sec * 1000 - now.getTime()) / 1000,
      );
      if (waitSec > 0) {
        throw new AppException(
          'RATE_LIMITED',
          'Code was sent recently',
          HttpStatus.TOO_MANY_REQUESTS,
          {
            retryAfterSec: waitSec,
          },
        );
      }
    }
    if (recent.length >= s.otp_max_per_hour) {
      throw new AppException(
        'RATE_LIMITED',
        'Too many codes this hour',
        HttpStatus.TOO_MANY_REQUESTS,
        {
          retryAfterSec: Math.ceil(
            (recent[recent.length - 1]!.createdAt.getTime() + HOUR - now.getTime()) / 1000,
          ),
        },
      );
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.otpCode.create({
      data: {
        phone,
        codeHash: this.hash(phone, code),
        expiresAt: new Date(now.getTime() + s.otp_ttl_sec * 1000),
        createdAt: now,
      },
    });
    await this.sender.send(phone, code);
    return { resendAfterSec: s.otp_resend_sec, expiresInSec: s.otp_ttl_sec };
  }

  /** Consumes the latest code for the phone or throws OTP_INVALID / OTP_EXPIRED / OTP_TOO_MANY_ATTEMPTS. */
  async verify(phone: string, code: string): Promise<void> {
    const s = await this.settings.get();
    const now = this.clock.now();
    const otp = await this.prisma.otpCode.findFirst({
      where: { phone, usedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp || otp.expiresAt <= now) {
      throw new AppException('OTP_EXPIRED', 'Code expired or not requested');
    }
    if (otp.attempts >= s.otp_max_attempts) {
      throw new AppException(
        'OTP_TOO_MANY_ATTEMPTS',
        'Too many attempts',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    // count the attempt first, conditionally, so parallel guesses cannot exceed the limit
    const counted = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, usedAt: null, attempts: { lt: s.otp_max_attempts } },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) {
      throw new AppException(
        'OTP_TOO_MANY_ATTEMPTS',
        'Too many attempts',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const a = Buffer.from(otp.codeHash, 'hex');
    const b = Buffer.from(this.hash(phone, code), 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new AppException('OTP_INVALID', 'Wrong code', HttpStatus.UNPROCESSABLE_ENTITY, {
        attemptsLeft: Math.max(0, s.otp_max_attempts - otp.attempts - 1),
      });
    }
    const used = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, usedAt: null },
      data: { usedAt: now },
    });
    if (used.count === 0) throw new AppException('OTP_EXPIRED', 'Code already used');
  }
}
