import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Me, UpdateMe } from '@elastica/shared';
import { Clock } from '../../common/clock.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { OtpService } from './otp.service.js';
import { TokensService } from './tokens.service.js';

const userInclude = { goals: { include: { goal: { select: { code: true } } } } } as const;

type UserRow = Awaited<ReturnType<PrismaService['user']['findUniqueOrThrow']>> & {
  goals: Array<{ goal: { code: string } }>;
};

/** Marketing consent: true / false once answered, null when never asked. */
export const marketingConsent = (u: {
  marketingConsentAt: Date | null;
  marketingOptOutAt: Date | null;
}) => (u.marketingOptOutAt ? false : u.marketingConsentAt ? true : null);

export function toMe(u: UserRow): Me {
  return {
    id: u.id,
    phone: u.phone,
    firstName: u.firstName,
    lastName: u.lastName,
    birthDate: u.birthDate ? u.birthDate.toISOString().slice(0, 10) : null,
    locale: u.locale,
    roles: u.roles,
    goals: u.goals.map((g) => g.goal.code).sort(),
    consentPdAt: u.consentPdAt?.toISOString() ?? null,
    consentPdVersion: u.consentPdVer,
    rulesAcceptedAt: u.rulesAcceptedAt?.toISOString() ?? null,
    marketingConsent: marketingConsent(u),
    profileComplete: !!(u.firstName && u.lastName && u.consentPdAt),
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OtpService) private readonly otp: OtpService,
    @Inject(TokensService) private readonly tokens: TokensService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  requestCode(phone: string, ip?: string) {
    return this.otp.request(phone, ip);
  }

  /**
   * Signs in by phone code. An unknown number becomes a new client; a number imported from
   * Altegio gets its existing profile and memberships at once.
   */
  async verifyCode(phone: string, code: string) {
    await this.otp.verify(phone, code);
    let user = await this.prisma.user.findUnique({ where: { phone }, include: userInclude });
    if (!user) {
      user = await this.prisma.user
        .create({ data: { phone, roles: ['client'] }, include: userInclude })
        .catch(async () =>
          // created by a parallel sign-in with the same number
          this.prisma.user.findUniqueOrThrow({ where: { phone }, include: userInclude }),
        );
    }
    if (user.isBlocked) {
      throw new AppException('ACCOUNT_BLOCKED', 'Account blocked', HttpStatus.FORBIDDEN);
    }
    const t = await this.tokens.issue(user);
    return {
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      accessExpiresInSec: t.accessExpiresInSec,
      user: toMe(user),
    };
  }

  async refresh(refreshToken: string) {
    const t = await this.tokens.rotate(refreshToken);
    return {
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      accessExpiresInSec: t.accessExpiresInSec,
      user: await this.me(t.userId),
    };
  }

  logout(refreshToken: string) {
    return this.tokens.revoke(refreshToken);
  }

  async me(userId: string): Promise<Me> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: userInclude });
    if (!user || user.deletedAt)
      throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    return toMe(user);
  }

  /** Profile on first login and later edits. Consent is stored with the time and text version. */
  async updateMe(userId: string, patch: UpdateMe): Promise<Me> {
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          firstName: patch.firstName,
          lastName: patch.lastName,
          locale: patch.locale,
          birthDate:
            patch.birthDate === undefined
              ? undefined
              : patch.birthDate === null
                ? null
                : new Date(`${patch.birthDate}T00:00:00Z`),
          ...(patch.consentPdVersion
            ? { consentPdAt: now, consentPdVer: patch.consentPdVersion }
            : {}),
          // both dates are kept: when she agreed and when she declined
          ...(patch.marketingConsent === true
            ? { marketingConsentAt: now, marketingOptOutAt: null }
            : patch.marketingConsent === false
              ? { marketingOptOutAt: now }
              : {}),
          ...(patch.rulesVersion ? { rulesAcceptedAt: now, rulesVer: patch.rulesVersion } : {}),
        },
      });
      if (patch.goals) {
        const goals = await tx.goal.findMany({
          where: { code: { in: patch.goals }, isActive: true },
          select: { id: true, code: true },
        });
        const unknown = patch.goals.filter((c) => !goals.some((g) => g.code === c));
        if (unknown.length) {
          throw new AppException('VALIDATION_FAILED', 'Unknown goals', HttpStatus.BAD_REQUEST, {
            goals: unknown,
          });
        }
        await tx.userGoal.deleteMany({ where: { userId } });
        await tx.userGoal.createMany({ data: goals.map((g) => ({ userId, goalId: g.id })) });
      }
    });
    return this.me(userId);
  }

  listGoals() {
    return this.prisma.goal.findMany({
      where: { isActive: true },
      orderBy: [{ sort: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, nameRu: true, nameKk: true },
    });
  }
}
