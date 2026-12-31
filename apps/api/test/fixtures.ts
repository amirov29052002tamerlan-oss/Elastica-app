import { randomBytes, randomInt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { Role, Settings } from '@elastica/shared';
import type { Prisma } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { Clock } from '../src/common/clock.js';
import { encryptSecret, sha256 } from '../src/common/crypto.js';
import { MembershipsService } from '../src/modules/memberships/memberships.service.js';
import { TokensService } from '../src/modules/auth/tokens.service.js';
import { type MockPushSender, PushSender } from '../src/modules/notifications/push-sender.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TEST_QR_KEY, testEnv } from './helpers.js';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** Controllable time for domain services. */
export class FakeClock extends Clock {
  private t = new Date('2026-12-14T03:00:00Z').getTime(); // Monday 08:00 in Almaty

  override now() {
    return new Date(this.t);
  }
  set(d: Date | string) {
    this.t = new Date(d).getTime();
  }
  advance(ms: number) {
    this.t += ms;
  }
}

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  clock: FakeClock;
  push: MockPushSender;
  get<T>(type: abstract new (...args: never[]) => T): T;
  close(): Promise<void>;
}

export async function bootApp(
  override: (b: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
): Promise<TestApp> {
  Object.assign(process.env, testEnv());
  const clock = new FakeClock();
  const moduleRef = await override(
    Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Clock)
      .useValue(clock),
  ).compile();
  const app = configureApp(moduleRef.createNestApplication({ rawBody: true }));
  await app.init();
  return {
    app,
    prisma: app.get(PrismaService),
    clock,
    push: app.get(PushSender) as MockPushSender,
    get: (type) => app.get(type as never),
    close: () => app.close(),
  };
}

let phoneSeq = randomInt(1_000_000, 8_000_000);
export const nextPhone = () => `+7705${String(phoneSeq++).padStart(7, '0')}`;

export async function makeUser(
  prisma: PrismaService,
  roles: Role[] = ['client'],
  extra: Partial<Prisma.UserCreateInput> = {},
) {
  return prisma.user.create({
    data: {
      phone: nextPhone(),
      firstName: 'Тест',
      lastName: 'Клиентка',
      roles,
      consentPdAt: new Date(),
      consentPdVer: 'test',
      ...extra,
    },
  });
}

export async function tokenFor(t: TestApp, user: { id: string; roles: Role[] }) {
  return (await t.get(TokensService).issue(user)).accessToken;
}

/** A self-contained branch with a room, a trainer, two class types and membership types. */
export async function makeWorld(t: TestApp) {
  const { prisma } = t;
  const branch = await prisma.branch.create({
    data: { name: `Test ${phoneSeq}`, qrSecretEnc: encryptSecret(randomBytes(32), TEST_QR_KEY) },
  });
  const room = await prisma.room.create({
    data: { branchId: branch.id, name: 'Зал', defaultCapacity: 10 },
  });
  const room2 = await prisma.room.create({
    data: { branchId: branch.id, name: 'Зал 2', defaultCapacity: 6 },
  });
  const trainerUser = await makeUser(prisma, ['trainer']);
  const trainer = await prisma.trainer.create({ data: { userId: trainerUser.id } });
  const trainer2User = await makeUser(prisma, ['trainer']);
  const trainer2 = await prisma.trainer.create({ data: { userId: trainer2User.id } });
  const stretch = await prisma.classType.create({
    data: { nameRu: 'Стретчинг', nameKk: 'Созылу' },
  });
  const pilates = await prisma.classType.create({ data: { nameRu: 'Пилатес', nameKk: 'Пилатес' } });

  const mtype = (
    data: Partial<Prisma.MembershipTypeUncheckedCreateInput>,
    classTypeIds = [stretch.id],
  ) =>
    prisma.membershipType.create({
      data: {
        nameRu: 'Абонемент',
        nameKk: 'Абонемент',
        visitsCount: 8,
        validityDays: 30,
        priceKzt: 30000,
        freezeDaysAllowed: 14,
        ...data,
        classTypes: { create: classTypeIds.map((classTypeId) => ({ classTypeId })) },
      },
    });

  const types = {
    p8: await mtype({ nameRu: '8 занятий', visitsCount: 8 }),
    p1: await mtype({ nameRu: 'Разовое', visitsCount: 1, freezeDaysAllowed: 0 }),
    unlim: await mtype({ nameRu: 'Безлимит', visitsCount: null }, [stretch.id, pilates.id]),
    daily: await mtype({ nameRu: '1 в день', visitsCount: 10, maxPerDay: 1, maxPerWeek: 2 }),
    firstVisit: await mtype({ nameRu: 'С первого визита', activation: 'on_first_visit' }),
  };

  let slot = 0;
  /** A session `inMs` from now (clock), unique time per call so rooms never overlap. */
  const session = async (
    inMs: number,
    opts: {
      capacity?: number;
      classTypeId?: string;
      durationMin?: number;
      status?: 'scheduled' | 'cancelled';
    } = {},
  ) => {
    const startsAt = new Date(t.clock.now().getTime() + inMs + (slot++ % 1000) * 1000);
    const duration = opts.durationMin ?? 55;
    // spread over rooms/trainers by creating a dedicated room per session: no overlap conflicts
    const r = await prisma.room.create({
      data: { branchId: branch.id, name: `R${slot}`, defaultCapacity: 10 },
    });
    const tu = await makeUser(prisma, ['trainer']);
    const tr = await prisma.trainer.create({ data: { userId: tu.id } });
    return prisma.classSession.create({
      data: {
        branchId: branch.id,
        classTypeId: opts.classTypeId ?? stretch.id,
        trainerId: tr.id,
        roomId: r.id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + duration * MIN),
        capacity: opts.capacity ?? 10,
        status: opts.status ?? 'scheduled',
      },
    });
  };

  return { branch, room, room2, trainer, trainer2, stretch, pilates, types, session };
}

export type World = Awaited<ReturnType<typeof makeWorld>>;

/** A paired kiosk tablet of the branch with a known device token. */
export async function makeKiosk(t: TestApp, branchId: string) {
  const token = randomBytes(24).toString('base64url');
  const device = await t.prisma.kioskDevice.create({
    data: { branchId, name: 'Стойка', deviceTokenHash: sha256(token), pairedAt: t.clock.now() },
  });
  return { device, token };
}

export async function giveMembership(t: TestApp, userId: string, typeId: string, at?: Date) {
  return t.prisma.$transaction((tx) =>
    t.get(MembershipsService).issue(tx, { userId, typeId, at: at ?? t.clock.now() }),
  );
}

/** Set global settings for a test; returns a function restoring the previous values. */
export async function setSettings(t: TestApp, patch: Partial<Settings>) {
  const before = await t.prisma.setting.findMany({
    where: { key: { in: Object.keys(patch) }, branchId: null },
  });
  for (const [key, value] of Object.entries(patch)) {
    const existing = await t.prisma.setting.findFirst({ where: { key, branchId: null } });
    if (existing)
      await t.prisma.setting.update({
        where: { id: existing.id },
        data: { value: value as never },
      });
    else await t.prisma.setting.create({ data: { key, value: value as never } });
  }
  return async () => {
    await t.prisma.setting.deleteMany({
      where: { key: { in: Object.keys(patch) }, branchId: null },
    });
    for (const b of before)
      await t.prisma.setting.create({ data: { key: b.key, value: b.value as never } });
  };
}

export async function ledgerSum(prisma: PrismaService, membershipId: string) {
  const agg = await prisma.membershipLedger.aggregate({
    where: { membershipId },
    _sum: { deltaVisits: true, deltaReserved: true },
  });
  return { visits: agg._sum.deltaVisits ?? 0, reserved: agg._sum.deltaReserved ?? 0 };
}

/** Every membership's cached balance equals its ledger sum. */
export async function expectBalancesMatchLedger(prisma: PrismaService) {
  const rows = await prisma.$queryRaw<Array<{ id: string; bad: boolean }>>`
    SELECT m.id,
      (m.visits_total IS NOT NULL AND m.visits_left IS DISTINCT FROM COALESCE(s.v, 0))
      OR m.reserved IS DISTINCT FROM COALESCE(s.r, 0) AS bad
    FROM memberships m
    LEFT JOIN (
      SELECT membership_id, SUM(delta_visits)::int v, SUM(delta_reserved)::int r
      FROM membership_ledger GROUP BY membership_id
    ) s ON s.membership_id = m.id`;
  const bad = rows.filter((r) => r.bad).map((r) => r.id);
  if (bad.length) throw new Error(`Balances differ from ledger: ${bad.join(', ')}`);
  return rows.length;
}
