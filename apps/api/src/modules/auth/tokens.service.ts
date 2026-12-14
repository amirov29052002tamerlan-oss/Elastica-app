import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@elastica/shared';
import { Clock } from '../../common/clock.js';
import { AppException } from '../../common/errors/app-exception.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';

const DAY = 24 * 60 * 60 * 1000;

/** "15m" / "900s" / "1h" / "900" -> seconds */
export function ttlSeconds(ttl: string): number {
  const m = /^(\d+)\s*([smhd]?)$/.exec(ttl.trim());
  if (!m) throw new Error(`Bad TTL: ${ttl}`);
  const mult = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2] as '' | 's' | 'm' | 'h' | 'd'];
  return Number(m[1]) * mult;
}

const unauthorized = (msg: string) =>
  new AppException('UNAUTHORIZED', msg, HttpStatus.UNAUTHORIZED);

/**
 * Access: JWT, 15 minutes. Refresh: opaque random token, stored as a hash, 30 days, rotated on
 * every use. Presenting an already rotated token revokes the whole chain (token theft).
 */
@Injectable()
export class TokensService {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get accessTtlSec() {
    return ttlSeconds(this.env.JWT_ACCESS_TTL);
  }

  private hash(token: string) {
    return createHmac('sha256', this.env.JWT_REFRESH_SECRET).update(token).digest('hex');
  }

  async issue(user: { id: string; roles: Role[] }, familyId: string = randomUUID()) {
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, roles: user.roles, typ: 'access' },
      { expiresIn: this.accessTtlSec },
    );
    const refreshToken = randomBytes(32).toString('base64url');
    const row = await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hash(refreshToken),
        familyId,
        expiresAt: new Date(this.clock.now().getTime() + this.env.JWT_REFRESH_TTL_DAYS * DAY),
      },
    });
    return { accessToken, refreshToken, accessExpiresInSec: this.accessTtlSec, rowId: row.id };
  }

  /** Returns the user id and a new token pair; the old refresh token stops working. */
  async rotate(refreshToken: string) {
    const now = this.clock.now();
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hash(refreshToken) },
      include: { user: { select: { id: true, roles: true, isBlocked: true, deletedAt: true } } },
    });
    if (!row) throw unauthorized('Unknown refresh token');
    if (row.revokedAt) {
      await this.revokeFamily(row.familyId);
      throw unauthorized('Refresh token reused');
    }
    if (row.expiresAt <= now) throw unauthorized('Refresh token expired');
    if (row.user.isBlocked || row.user.deletedAt) {
      await this.revokeFamily(row.familyId);
      throw new AppException('ACCOUNT_BLOCKED', 'Account blocked', HttpStatus.FORBIDDEN);
    }
    // conditional revoke: of two parallel refreshes with one token only one wins
    const revoked = await this.prisma.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (revoked.count === 0) {
      await this.revokeFamily(row.familyId);
      throw unauthorized('Refresh token reused');
    }
    const next = await this.issue(row.user, row.familyId);
    await this.prisma.refreshToken.update({
      where: { id: row.id },
      data: { replacedBy: next.rowId },
    });
    return { userId: row.user.id, ...next };
  }

  async revoke(refreshToken: string) {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hash(refreshToken) },
    });
    if (row) await this.revokeFamily(row.familyId);
  }

  private async revokeFamily(familyId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
  }
}
