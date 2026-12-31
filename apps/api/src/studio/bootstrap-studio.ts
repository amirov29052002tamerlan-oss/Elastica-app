import { randomBytes } from 'node:crypto';
import { LEGAL_KINDS, resolveSettings, zonedDate } from '@elastica/shared';
import { encryptSecret } from '../common/crypto.js';
import type { Env } from '../config/env.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import {
  BRANCHES,
  CLASS_TYPES,
  CLASS_TYPE_GOALS,
  GOALS,
  ROOMS,
  TRAINERS,
  WEEKLY_TEMPLATE,
} from './studio-data.js';

export interface BootstrapOptions {
  qrEncKey: string;
  owner: { phone: string; firstName: string | null; lastName: string | null } | null;
  withStudio: boolean;
  now?: Date;
}

export interface BootstrapResult {
  owner: boolean;
  goals: number;
  branches: number;
  classTypes: number;
  trainers: number;
  templates: number;
}

/** Fills an empty production database; anything already there is left as it is. One transaction. */
export function bootstrapStudio(
  prisma: PrismaClient,
  opts: BootstrapOptions,
): Promise<BootstrapResult> {
  return prisma.$transaction(
    async (tx) => {
      // two runs at once: the second waits and then finds everything in place
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('bootstrap-production'))`;
      const done: BootstrapResult = {
        owner: false,
        goals: 0,
        branches: 0,
        classTypes: 0,
        trainers: 0,
        templates: 0,
      };

      if (!(await tx.user.findFirst({ where: { roles: { has: 'owner' } } }))) {
        if (!opts.owner) throw new Error('There is no owner yet: pass --owner-phone');
        const { phone, firstName, lastName } = opts.owner;
        const existing = await tx.user.findUnique({ where: { phone } });
        const roles = [...new Set([...(existing?.roles ?? []), 'owner', 'admin'] as const)];
        await tx.user.upsert({
          where: { phone },
          create: { phone, firstName, lastName, roles },
          update: { roles },
        });
        done.owner = true;
      }

      const goals = await tx.goal.createMany({ data: [...GOALS], skipDuplicates: true });
      done.goals = goals.count;

      if (!opts.withStudio || (await tx.branch.count()) > 0) return done;

      const now = opts.now ?? new Date();
      const goalIds = new Map((await tx.goal.findMany()).map((g) => [g.code, g.id]));
      const branches = new Map<string, string>();
      for (const { key, ...b } of BRANCHES) {
        const row = await tx.branch.create({
          data: { ...b, qrSecretEnc: encryptSecret(randomBytes(32), opts.qrEncKey) },
        });
        branches.set(key, row.id);
        done.branches++;
      }
      const rooms = new Map<string, { id: string; defaultCapacity: number }>();
      for (const r of ROOMS) {
        rooms.set(
          r.key,
          await tx.room.create({
            data: {
              branchId: branches.get(r.branch)!,
              name: r.name,
              defaultCapacity: r.defaultCapacity,
            },
          }),
        );
      }
      const classTypes = new Map<string, string>();
      for (const { key, ...ct } of CLASS_TYPES) {
        const row = await tx.classType.create({
          data: {
            ...ct,
            goals: {
              create: (CLASS_TYPE_GOALS[key] ?? []).map((c) => ({ goalId: goalIds.get(c)! })),
            },
          },
        });
        classTypes.set(key, row.id);
        done.classTypes++;
      }
      const trainers = new Map<string, string>();
      for (const t of TRAINERS) {
        // no phone: nobody can sign in as a trainer until the owner enters the real number
        const user = await tx.user.create({
          data: { firstName: t.firstName, lastName: t.lastName, roles: ['trainer'] },
        });
        const row = await tx.trainer.create({
          data: {
            userId: user.id,
            bioRu: t.bioRu,
            bioKk: t.bioKk,
            classTypes: { create: t.classTypes.map((k) => ({ classTypeId: classTypes.get(k)! })) },
          },
        });
        trainers.set(t.key, row.id);
        done.trainers++;
      }
      const validFrom = new Date(`${zonedDate(now, BRANCHES[0].timezone)}T00:00:00Z`);
      const templates = await tx.scheduleTemplate.createMany({
        data: WEEKLY_TEMPLATE.flatMap((w) =>
          w.weekdays.map((weekday) => ({
            classTypeId: classTypes.get(w.classType)!,
            trainerId: trainers.get(w.trainer)!,
            roomId: rooms.get(w.room)!.id,
            weekday,
            startTime: w.time,
            durationMin: w.durationMin,
            capacity: rooms.get(w.room)!.defaultCapacity,
            validFrom,
          })),
        ),
      });
      done.templates = templates.count;
      return done;
    },
    { timeout: 60_000 },
  );
}

/** What still has to be filled in before clients and store reviewers come (in Russian: for the studio). */
export async function launchProblems(prisma: PrismaClient, env: Env): Promise<string[]> {
  const [settingRows, legal, types, owners, trainersWithoutPhone, kiosks] = await Promise.all([
    prisma.setting.findMany({ where: { branchId: null }, select: { key: true, value: true } }),
    prisma.legalDocument.findMany({
      where: { publishedAt: { not: null } },
      orderBy: { publishedAt: 'desc' },
    }),
    prisma.membershipType.count({ where: { isArchived: false } }),
    prisma.user.count({ where: { roles: { has: 'owner' } } }),
    prisma.trainer.count({ where: { isActive: true, user: { phone: null } } }),
    prisma.kioskDevice.count({ where: { isActive: true, pairedAt: { not: null } } }),
  ]);
  const s = resolveSettings(settingRows);
  const names = {
    privacy: 'политика конфиденциальности',
    offer: 'публичная оферта',
    studio_rules: 'правила студии',
    pd_consent: 'согласие на обработку данных',
  } as const;
  const out: string[] = [];
  if (!owners) out.push('нет владельца: запустите команду с --owner-phone');
  for (const kind of LEGAL_KINDS) {
    const doc = legal.find((d) => d.kind === kind);
    if (!doc || doc.version === 'demo')
      out.push(`нет текста «${names[kind]}» (Баннеры и тексты → Тексты)`);
  }
  if (!types) out.push('в каталоге нет абонементов (Абонементы)');
  if (!s.studio_contacts.phone && !s.studio_contacts.whatsapp)
    out.push('не указаны телефон или WhatsApp студии (Настройки → Студия)');
  if (trainersWithoutPhone)
    out.push(`тренеров без телефона: ${trainersWithoutPhone}, они не смогут войти (Сотрудники)`);
  if (!kiosks) out.push('ни один планшет не привязан (Киоски QR)');
  if (env.OTP_PROVIDER === 'mock') out.push('SMS не подключены: OTP_PROVIDER=mock');
  if (env.PUSH_PROVIDER === 'mock') out.push('push не отправляются: PUSH_PROVIDER=mock');
  if (env.PAYMENT_PROVIDER === 'mock' && s.online_sale_enabled)
    out.push('оплата тестовая: PAYMENT_PROVIDER=mock. Подключите Kaspi или выключите покупку');
  if (env.PAYMENT_PROVIDER === 'kaspi_manual' && s.online_sale_enabled && !s.kaspi_manual_url)
    out.push('нет общей ссылки Kaspi Pay (Настройки → Оплата в приложении)');
  if (!env.REVIEW_LOGIN_PHONE)
    out.push('не настроен вход для проверяющих магазинов: REVIEW_LOGIN_PHONE, REVIEW_LOGIN_CODE');
  return out;
}
