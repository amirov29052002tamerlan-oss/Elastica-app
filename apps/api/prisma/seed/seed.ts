import { randomBytes } from 'node:crypto';
import {
  DEFAULT_SETTINGS,
  addDays,
  isoWeekday,
  zonedDate,
  zonedTimeToUtc,
  type LedgerOp,
} from '@elastica/shared';
import { Prisma, type PrismaClient } from '../../src/generated/prisma/client.js';
import { encryptSecret, sha256 } from '../../src/common/crypto.js';
import {
  BRANCHES,
  CLASS_TYPES,
  CLASS_TYPE_GOALS,
  CLIENTS,
  GOALS,
  MEMBERSHIP_TYPES,
  ROOMS,
  STAFF,
  TRAINERS,
  WEEKLY_TEMPLATE,
} from './data.js';

const DAY = 24 * 60 * 60 * 1000;
/** Paired kiosk of the first branch (Nazhimedenova). */
export const DEMO_KIOSK_TOKEN = 'demo-kiosk-token-change-me';
/** Paired kiosk of the second branch (Baitursynova). */
export const DEMO_KIOSK_TOKEN_2 = 'demo-kiosk-token-2-change-me';
/** One-time code to pair a tablet on /kiosk in development, valid for a week after the seed. */
export const DEMO_KIOSK_PAIRING_CODE = '000000';
const PAST_DAYS = 7;
/** Past classes and visits, so the owner's reports have a month to show. */
const HISTORY_DAYS = 35;
const AHEAD_DAYS = 14;

/** Deterministic PRNG so every seed run produces the same demo picture. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TABLES = [
  'push_tickets',
  'campaign_recipients',
  'campaigns',
  'user_goals',
  'class_type_goals',
  'goals',
  'audit_log',
  'settings',
  'legal_documents',
  'banners',
  'notifications',
  'checkins',
  'kiosk_devices',
  'payment_events',
  'membership_ledger',
  'bookings',
  'waitlist_entries',
  'memberships',
  'orders',
  'membership_type_class_types',
  'membership_types',
  'class_sessions',
  'schedule_templates',
  'trainer_class_types',
  'trainers',
  'class_types',
  'client_notes',
  'refresh_tokens',
  'push_tokens',
  'otp_codes',
  'users',
  'rooms',
  'branches',
];

export interface SeedSummary {
  branches: number;
  classTypes: number;
  trainers: number;
  membershipTypes: number;
  clients: number;
  upcomingSessions: number;
  scheduleDays: number;
}

/**
 * Resets the database to the demo state. Destroys all data: never run on production.
 * `now` is injectable for tests.
 */
export async function seed(
  prisma: PrismaClient,
  opts: { qrEncKey: string; now?: Date },
): Promise<SeedSummary> {
  const now = opts.now ?? new Date();
  const tz = BRANCHES[0].timezone;
  const today = zonedDate(now, tz);
  const rand = rng(20261214);

  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(', ')} CASCADE`,
  );

  // ---- branches, rooms, settings ----
  const branches: Record<string, { id: string }> = {};
  for (const { key, ...b } of BRANCHES) {
    branches[key] = await prisma.branch.create({
      data: { ...b, qrSecretEnc: encryptSecret(randomBytes(32), opts.qrEncKey) },
    });
  }
  const branch = branches[BRANCHES[0].key]!;
  const rooms: Record<string, { id: string; branchId: string; defaultCapacity: number }> = {};
  for (const r of ROOMS) {
    rooms[r.key] = await prisma.room.create({
      data: { branchId: branches[r.branch]!.id, name: r.name, defaultCapacity: r.defaultCapacity },
    });
  }
  await prisma.setting.createMany({
    data: Object.entries({
      ...DEFAULT_SETTINGS,
      // demo contacts, replaced by the studio's real ones in the admin
      studio_contacts: {
        phone: '+77001234567',
        whatsapp: '+77001234567',
        instagram: 'elastica.studio',
        two_gis_url: 'https://2gis.kz/almaty',
      },
    }).map(([key, value]) => ({ key, value: value ?? Prisma.JsonNull })),
  });
  for (const [key, token] of [
    [BRANCHES[0].key, DEMO_KIOSK_TOKEN],
    [BRANCHES[1].key, DEMO_KIOSK_TOKEN_2],
  ] as const) {
    await prisma.kioskDevice.create({
      data: {
        branchId: branches[key]!.id,
        name: 'Планшет на стойке',
        deviceTokenHash: sha256(token),
        pairedAt: now,
      },
    });
  }
  await prisma.kioskDevice.create({
    data: {
      branchId: branch.id,
      name: 'Планшет (для привязки)',
      deviceTokenHash: sha256(randomBytes(32).toString('base64url')),
      pairingCodeHash: sha256(`pair:${DEMO_KIOSK_PAIRING_CODE}`),
      pairingExpiresAt: new Date(now.getTime() + 7 * DAY),
    },
  });

  // ---- staff ----
  const staff: Record<string, { id: string }> = {};
  for (const s of STAFF) {
    staff[s.key] = await prisma.user.create({
      data: {
        phone: s.phone,
        firstName: s.firstName,
        lastName: s.lastName,
        roles: [...s.roles],
        consentPdAt: now,
        consentPdVer: 'demo',
      },
    });
  }

  // ---- class types, trainers ----
  const goals: Record<string, { id: string }> = {};
  for (const g of GOALS) goals[g.code] = await prisma.goal.create({ data: g });
  const classTypes: Record<string, { id: string }> = {};
  for (const { key, ...ct } of CLASS_TYPES) {
    classTypes[key] = await prisma.classType.create({
      data: {
        ...ct,
        goals: { create: (CLASS_TYPE_GOALS[key] ?? []).map((c) => ({ goalId: goals[c]!.id })) },
      },
    });
  }
  const trainers: Record<string, { id: string }> = {};
  for (const t of TRAINERS) {
    const user = await prisma.user.create({
      data: {
        phone: t.phone,
        firstName: t.firstName,
        lastName: t.lastName,
        roles: ['trainer'],
        consentPdAt: now,
        consentPdVer: 'demo',
      },
    });
    trainers[t.key] = await prisma.trainer.create({
      data: {
        userId: user.id,
        bioRu: t.bioRu,
        bioKk: t.bioKk,
        classTypes: {
          create: t.classTypes.map((k) => ({ classTypeId: classTypes[k]!.id })),
        },
      },
    });
  }

  // ---- membership types ----
  const mTypes: Record<
    string,
    {
      id: string;
      visitsCount: number | null;
      validityDays: number;
      priceKzt: number;
      allowed: string[];
      maxPerDay: number | null;
    }
  > = {};
  for (const { key, classTypes: cts, ...mt } of MEMBERSHIP_TYPES) {
    const created = await prisma.membershipType.create({
      data: {
        ...mt,
        classTypes: { create: cts.map((k) => ({ classTypeId: classTypes[k]!.id })) },
      },
    });
    mTypes[key] = {
      id: created.id,
      visitsCount: created.visitsCount,
      validityDays: created.validityDays,
      priceKzt: created.priceKzt,
      allowed: cts.map((k) => classTypes[k]!.id),
      maxPerDay: created.maxPerDay,
    };
  }

  // ---- schedule: templates + sessions from today-35 to today+13 ----
  const validFrom = new Date(`${addDays(today, -HISTORY_DAYS)}T00:00:00Z`);
  type Sess = {
    id: string;
    branchId: string;
    startsAt: Date;
    endsAt: Date;
    capacity: number;
    classTypeId: string;
    date: string;
    taken: number;
  };
  const sessions: Sess[] = [];
  for (const row of WEEKLY_TEMPLATE) {
    const room = rooms[row.room]!;
    for (const weekday of row.weekdays) {
      const tpl = await prisma.scheduleTemplate.create({
        data: {
          classTypeId: classTypes[row.classType]!.id,
          trainerId: trainers[row.trainer]!.id,
          roomId: room.id,
          weekday,
          startTime: row.time,
          durationMin: row.durationMin,
          capacity: room.defaultCapacity,
          validFrom,
        },
      });
      for (let d = -HISTORY_DAYS; d < AHEAD_DAYS; d++) {
        const date = addDays(today, d);
        if (isoWeekday(date) !== weekday) continue;
        const startsAt = zonedTimeToUtc(date, row.time, tz);
        const endsAt = new Date(startsAt.getTime() + row.durationMin * 60000);
        const s = await prisma.classSession.create({
          data: {
            branchId: room.branchId,
            templateId: tpl.id,
            classTypeId: tpl.classTypeId,
            trainerId: tpl.trainerId,
            roomId: room.id,
            startsAt,
            endsAt,
            capacity: room.defaultCapacity,
            status: endsAt < now ? 'completed' : 'scheduled',
          },
        });
        sessions.push({
          id: s.id,
          branchId: s.branchId,
          startsAt,
          endsAt,
          capacity: s.capacity,
          classTypeId: s.classTypeId,
          date,
          taken: 0,
        });
      }
    }
  }
  sessions.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  // ---- clients, orders, memberships, bookings, ledger ----
  const providers = ['cash', 'kaspi_manual', 'card_pos', 'mock'] as const;
  let orderSeq = 1000;
  const ledger = (
    membershipId: string,
    op: LedgerOp,
    dv: number,
    dr: number,
    extra: {
      bookingId?: string;
      deltaDays?: number;
      actorId?: string;
      comment?: string;
      createdAt?: Date;
    } = {},
  ) =>
    prisma.membershipLedger.create({
      data: { membershipId, op, deltaVisits: dv, deltaReserved: dr, ...extra },
    });

  const clientsWithPass: Array<{
    userId: string;
    membershipId: string;
    allowed: string[];
    frozen: boolean;
  }> = [];

  // The month before the current memberships: an expired one with visits, misses and a sale.
  // Its own generator keeps the rest of the demo picture as it was.
  const branchList = Object.values(branches);
  const past = rng(7);
  const history = async (userId: string, i: number) => {
    const mt = mTypes[(['p8', 'p4', 'p8', 'single'] as const)[i % 4]!]!;
    const boughtAt = new Date(now.getTime() - (HISTORY_DAYS - (i % 5)) * DAY);
    const until = new Date(
      Math.min(boughtAt.getTime() + mt.validityDays * DAY, now.getTime() - (PAST_DAYS + 4) * DAY),
    );
    const inStudio = i % 3 !== 0;
    const refunded = i === 7;
    const order = await prisma.order.create({
      data: {
        number: `E-${orderSeq++}`,
        userId,
        membershipTypeId: mt.id,
        amountKzt: mt.priceKzt,
        status: refunded ? 'refunded' : 'paid',
        provider: inStudio
          ? (['cash', 'kaspi_qr_pos', 'card_pos'] as const)[i % 3]!
          : 'kaspi_manual',
        soldById: inStudio ? staff.admin!.id : null,
        branchId: inStudio ? branchList[i % branchList.length]!.id : null,
        expiresAt: new Date(boughtAt.getTime() + 15 * 60000),
        paidAt: boughtAt,
        refundedAt: refunded ? new Date(boughtAt.getTime() + 20 * DAY) : null,
        refundedAmountKzt: refunded ? mt.priceKzt / 2 : null,
        refundedById: refunded ? staff.owner!.id : null,
        createdAt: boughtAt,
      },
    });
    const m = await prisma.membership.create({
      data: {
        userId,
        typeId: mt.id,
        visitsTotal: mt.visitsCount,
        visitsLeft: 0,
        reserved: 0,
        startsAt: boughtAt,
        expiresAt: until,
        status: refunded ? 'cancelled' : 'expired',
        orderId: order.id,
        createdAt: boughtAt,
      },
    });
    const total = mt.visitsCount ?? 0;
    await ledger(m.id, 'purchase', total, 0, { createdAt: boughtAt });
    let left = total;
    const usedDays = new Set<string>();
    for (const s of sessions) {
      if (left === 0 || s.startsAt >= until) break;
      if (s.startsAt < boughtAt || !mt.allowed.includes(s.classTypeId)) continue;
      if (s.taken >= s.capacity || usedDays.has(s.date) || past() < 0.9) continue;
      usedDays.add(s.date);
      const roll = past();
      const status = roll < 0.1 ? 'no_show' : roll < 0.2 ? 'late_cancel' : 'attended';
      if (status !== 'late_cancel') s.taken++;
      left--;
      const b = await prisma.booking.create({
        data: {
          sessionId: s.id,
          userId,
          membershipId: m.id,
          status,
          source: 'app',
          cancelledAt: status === 'late_cancel' ? new Date(s.startsAt.getTime() - 3600000) : null,
          createdAt: new Date(s.startsAt.getTime() - DAY),
        },
      });
      const at = { bookingId: b.id, createdAt: s.startsAt };
      await ledger(m.id, 'reserve', 0, 1, { ...at, actorId: userId });
      await ledger(m.id, 'debit', -1, -1, {
        ...at,
        comment: status === 'attended' ? undefined : status,
      });
      if (status === 'attended') {
        await prisma.checkin.create({
          data: {
            bookingId: b.id,
            userId,
            branchId: s.branchId,
            method: past() < 0.8 ? 'qr' : 'manual',
            createdAt: s.startsAt,
          },
        });
      }
    }
    if (left) await ledger(m.id, refunded ? 'cancel' : 'expire', -left, 0, { createdAt: until });
  };

  for (const [i, c] of CLIENTS.entries()) {
    const user = await prisma.user.create({
      data: {
        phone: c.phone,
        firstName: c.firstName,
        lastName: c.lastName,
        locale: c.locale,
        roles: ['client'],
        consentPdAt: now,
        consentPdVer: 'demo',
        rulesAcceptedAt: now,
        rulesVer: 'demo',
        // two thirds agreed to news and offers, some declined, some were never asked
        marketingConsentAt: i % 3 !== 2 ? now : null,
        marketingOptOutAt: i % 6 === 5 ? now : null,
      },
    });
    await history(user.id, i);
    if (!c.membership) continue;
    const mt = mTypes[c.membership.type]!;
    const m = c.membership;

    const purchasedAt =
      m.state === 'expiring'
        ? new Date(now.getTime() - (mt.validityDays - 2) * DAY)
        : new Date(now.getTime() - (PAST_DAYS + 1 + (i % 3)) * DAY);
    const pending = m.state === 'pending_activation';
    const frozen = m.state === 'frozen';
    const freezeDays = frozen ? 7 : 0;
    const startsAt = pending ? null : purchasedAt;
    const expiresAt = pending
      ? null
      : new Date(purchasedAt.getTime() + (mt.validityDays + freezeDays) * DAY);

    const order = await prisma.order.create({
      data: {
        number: `E-${orderSeq++}`,
        userId: user.id,
        membershipTypeId: mt.id,
        amountKzt: mt.priceKzt,
        status: 'paid',
        provider: providers[i % providers.length]!,
        expiresAt: new Date(purchasedAt.getTime() + 15 * 60000),
        paidAt: purchasedAt,
        soldById: i % 2 === 0 ? staff.admin!.id : null,
        branchId: i % 2 === 0 ? branchList[i % 4 === 0 ? 0 : 1]!.id : null,
        createdAt: purchasedAt,
      },
    });
    const membership = await prisma.membership.create({
      data: {
        userId: user.id,
        typeId: mt.id,
        visitsTotal: mt.visitsCount,
        visitsLeft: mt.visitsCount,
        reserved: 0,
        startsAt,
        expiresAt,
        activateBy: pending
          ? new Date(purchasedAt.getTime() + DEFAULT_SETTINGS.auto_activate_days * DAY)
          : null,
        status: pending ? 'pending_activation' : frozen ? 'frozen' : 'active',
        frozenFrom: frozen ? new Date(now.getTime() - DAY) : null,
        frozenUntil: frozen ? new Date(now.getTime() + 6 * DAY) : null,
        freezeDaysUsed: freezeDays,
        orderId: order.id,
        createdAt: purchasedAt,
      },
    });
    await ledger(membership.id, 'purchase', mt.visitsCount ?? 0, 0, { createdAt: purchasedAt });
    if (frozen)
      await ledger(membership.id, 'freeze', 0, 0, { deltaDays: freezeDays, actorId: user.id });

    // past visits: reserve + debit, attended with a QR check-in
    const usedDays = new Set<string>();
    let visits = 0;
    for (const s of sessions) {
      if (visits >= m.pastVisits) break;
      if (s.endsAt >= now || s.startsAt < purchasedAt || !mt.allowed.includes(s.classTypeId))
        continue;
      if (s.taken >= s.capacity || usedDays.has(s.date) || rand() < 0.4) continue;
      usedDays.add(s.date);
      s.taken++;
      visits++;
      const noShow = visits === 2 && i % 4 === 0;
      const b = await prisma.booking.create({
        data: {
          sessionId: s.id,
          userId: user.id,
          membershipId: membership.id,
          status: noShow ? 'no_show' : 'attended',
          source: 'app',
          createdAt: new Date(s.startsAt.getTime() - DAY),
        },
      });
      await ledger(membership.id, 'reserve', 0, 1, { bookingId: b.id, actorId: user.id });
      await ledger(membership.id, 'debit', mt.visitsCount === null ? 0 : -1, -1, {
        bookingId: b.id,
        comment: noShow ? 'no_show' : undefined,
      });
      if (!noShow) {
        await prisma.checkin.create({
          data: {
            bookingId: b.id,
            userId: user.id,
            branchId: s.branchId,
            method: 'qr',
            createdAt: s.startsAt,
          },
        });
      }
    }
    clientsWithPass.push({
      userId: user.id,
      membershipId: membership.id,
      allowed: mt.allowed,
      frozen,
    });
  }

  // upcoming bookings: 1–2 per non-frozen client in the next 3 days
  const upcoming = sessions.filter(
    (s) => s.startsAt > now && s.startsAt.getTime() < now.getTime() + 3 * DAY,
  );
  for (const c of clientsWithPass) {
    if (c.frozen) continue;
    const m = await prisma.membership.findUniqueOrThrow({ where: { id: c.membershipId } });
    let want = 1 + Math.floor(rand() * 2);
    const days = new Set<string>();
    for (const s of upcoming) {
      if (want === 0) break;
      if (m.visitsTotal !== null) {
        const sum = await sumLedger(prisma, m.id);
        if (sum.visits - sum.reserved <= 0) break;
      }
      if (
        !c.allowed.includes(s.classTypeId) ||
        s.taken >= s.capacity ||
        days.has(s.date) ||
        rand() < 0.5
      )
        continue;
      if (m.expiresAt && s.startsAt > m.expiresAt) continue;
      days.add(s.date);
      s.taken++;
      want--;
      const b = await prisma.booking.create({
        data: {
          sessionId: s.id,
          userId: c.userId,
          membershipId: m.id,
          status: 'booked',
          source: 'app',
        },
      });
      await ledger(m.id, 'reserve', 0, 1, { bookingId: b.id, actorId: c.userId });
    }
  }

  // one full session with a waitlist, to demo "Мест нет" and the waitlist
  const full = upcoming.find((s) => s.taken > 0 && s.startsAt.getTime() > now.getTime() + DAY);
  if (full) {
    await prisma.classSession.update({ where: { id: full.id }, data: { capacity: full.taken } });
    const waiters = clientsWithPass
      .filter((c) => !c.frozen && c.allowed.includes(full.classTypeId))
      .slice(-2);
    for (const [n, w] of waiters.entries()) {
      const already = await prisma.booking.findFirst({
        where: { sessionId: full.id, userId: w.userId },
      });
      if (already) continue;
      await prisma.waitlistEntry.create({
        data: {
          sessionId: full.id,
          userId: w.userId,
          createdAt: new Date(now.getTime() - (2 - n) * 3600000),
        },
      });
    }
  }

  // refresh cached balances from the ledger (the only way they ever change)
  for (const c of clientsWithPass) {
    const m = await prisma.membership.findUniqueOrThrow({ where: { id: c.membershipId } });
    const sum = await sumLedger(prisma, m.id);
    await prisma.membership.update({
      where: { id: m.id },
      data: { visitsLeft: m.visitsTotal === null ? null : sum.visits, reserved: sum.reserved },
    });
  }

  // ---- content ----
  await prisma.legalDocument.createMany({
    data: (['pd_consent', 'privacy', 'offer', 'studio_rules'] as const).map((kind) => ({
      kind,
      version: 'demo',
      bodyRu: `Демо-текст (${kind}). Итоговый текст готовит юрист студии.`,
      bodyKk: `Демо мәтін (${kind}). Түпкілікті мәтінді студия заңгері дайындайды.`,
      publishedAt: now,
    })),
  });
  await prisma.banner.create({
    data: {
      branchId: branch.id,
      titleRu: 'Первое занятие — 3 000 ₸',
      titleKk: 'Алғашқы сабақ — 3 000 ₸',
      imageUrl: 'http://s3.localhost/elastica/banners/demo.jpg',
      link: 'app:catalog',
      sort: 1,
    },
  });
  await prisma.campaign.create({
    data: {
      titleRu: 'Мы скучаем!',
      titleKk: 'Сізді сағындық!',
      bodyRu: 'Вас давно не было на занятиях. Выберите удобное время на этой неделе.',
      bodyKk: 'Сабаққа көптен келмедіңіз. Осы аптадан өзіңізге ыңғайлы уақытты таңдаңыз.',
      link: 'app:schedule',
      segment: { kind: 'sleeping', days: 14 },
      createdById: staff.admin!.id,
    },
  });

  return {
    classTypes: CLASS_TYPES.length,
    branches: BRANCHES.length,
    trainers: TRAINERS.length,
    membershipTypes: MEMBERSHIP_TYPES.length,
    clients: CLIENTS.length,
    upcomingSessions: sessions.filter((s) => s.startsAt >= now).length,
    scheduleDays: AHEAD_DAYS,
  };
}

export async function sumLedger(prisma: PrismaClient, membershipId: string) {
  const agg = await prisma.membershipLedger.aggregate({
    where: { membershipId },
    _sum: { deltaVisits: true, deltaReserved: true },
  });
  return { visits: agg._sum.deltaVisits ?? 0, reserved: agg._sum.deltaReserved ?? 0 };
}
