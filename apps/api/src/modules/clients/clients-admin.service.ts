import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type ClientDetail,
  type ClientListQuery,
  type ClientRow,
  type CreateClient,
  type UpdateClient,
  normalizePhone,
} from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import { isUniqueViolation, lockUser } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { marketingConsent } from '../auth/auth.service.js';
import { AuditService } from '../audit/audit.service.js';
import { toMembershipDto } from '../memberships/memberships.service.js';

const ACTIVE = ['pending_activation', 'active', 'frozen'] as const;

export const fullName = (u: { firstName: string | null; lastName: string | null } | null) =>
  u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || null : null;

const phoneTaken = (userId?: string) =>
  new AppException('PHONE_TAKEN', 'Phone belongs to another user', HttpStatus.CONFLICT, {
    ...(userId ? { userId } : {}),
  });

/** Client cards for the front desk: search, create by phone call, notes, merge duplicates. */
@Injectable()
export class ClientsAdminService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Search by phone in any format or by first / last name. Merged and deleted cards are hidden. */
  async list(q: ClientListQuery): Promise<{ items: ClientRow[]; total: number }> {
    const where: Prisma.UserWhereInput = { deletedAt: null, mergedIntoId: null };
    const term = q.q?.trim();
    if (term) {
      const digits = term.replace(/\D/g, '');
      const phone = normalizePhone(term);
      if (phone) where.phone = phone;
      else if (digits.length >= 3 && digits.length === term.replace(/[\s()+-]/g, '').length) {
        // a part of a number: 8707..., 1234567; a leading 8 means +7
        where.phone = { contains: digits.startsWith('8') ? digits.slice(1) : digits };
      } else {
        const words = term.split(/\s+/).filter(Boolean).slice(0, 3);
        where.AND = words.map((w) => ({
          OR: [
            { firstName: { contains: w, mode: 'insensitive' } },
            { lastName: { contains: w, mode: 'insensitive' } },
          ],
        }));
      }
    }
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        include: {
          _count: { select: { memberships: { where: { status: { in: [...ACTIVE] } } } } },
        },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    const visits = rows.length
      ? await this.prisma.checkin.groupBy({
          by: ['userId'],
          where: { userId: { in: rows.map((r) => r.id) } },
          _max: { createdAt: true },
        })
      : [];
    const last = new Map(visits.map((v) => [v.userId, v._max.createdAt]));
    return {
      total,
      items: rows.map((u) => ({
        id: u.id,
        phone: u.phone,
        firstName: u.firstName,
        lastName: u.lastName,
        isBlocked: u.isBlocked,
        roles: u.roles,
        activeMemberships: u._count.memberships,
        lastVisitAt: last.get(u.id)?.toISOString() ?? null,
        createdAt: u.createdAt.toISOString(),
      })),
    };
  }

  /** A client who phoned the studio. Consent is given by her at the first login in the app. */
  async create(input: CreateClient, actorId: string) {
    try {
      const u = await this.prisma.user.create({
        data: {
          phone: input.phone,
          firstName: input.firstName,
          lastName: input.lastName,
          birthDate: input.birthDate ? new Date(`${input.birthDate}T00:00:00Z`) : null,
          roles: ['client'],
        },
      });
      await this.audit.log({
        actorId,
        entity: 'user',
        entityId: u.id,
        action: 'create',
        after: input,
      });
      return this.detail(u.id);
    } catch (err) {
      if (isUniqueViolation(err)) {
        const other = await this.prisma.user.findUnique({ where: { phone: input.phone } });
        throw phoneTaken(other?.id);
      }
      throw err;
    }
  }

  async detail(userId: string): Promise<ClientDetail> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        goals: { include: { goal: { select: { code: true } } } },
        memberships: {
          include: { type: { include: { classTypes: { select: { classTypeId: true } } } } },
          orderBy: { createdAt: 'desc' },
        },
        notesAbout: {
          include: { author: { select: { firstName: true, lastName: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!u) throw new AppException('NOT_FOUND', 'Client not found', HttpStatus.NOT_FOUND);
    const visitsTotal = await this.prisma.checkin.count({ where: { userId } });
    return {
      id: u.id,
      phone: u.phone,
      firstName: u.firstName,
      lastName: u.lastName,
      birthDate: u.birthDate?.toISOString().slice(0, 10) ?? null,
      locale: u.locale,
      roles: u.roles,
      goals: u.goals.map((g) => g.goal.code),
      isBlocked: u.isBlocked,
      deletedAt: u.deletedAt?.toISOString() ?? null,
      mergedIntoId: u.mergedIntoId,
      consentPdAt: u.consentPdAt?.toISOString() ?? null,
      marketingConsent: marketingConsent(u),
      createdAt: u.createdAt.toISOString(),
      visitsTotal,
      memberships: u.memberships.map(toMembershipDto),
      notes: u.notesAbout.map((n) => ({
        id: n.id,
        body: n.body,
        authorName: fullName(n.author),
        createdAt: n.createdAt.toISOString(),
      })),
    };
  }

  async update(userId: string, patch: UpdateClient, actorId: string) {
    const before = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!before || before.deletedAt)
      throw new AppException('NOT_FOUND', 'Client not found', HttpStatus.NOT_FOUND);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: {
            phone: patch.phone,
            firstName: patch.firstName,
            lastName: patch.lastName,
            birthDate:
              patch.birthDate === undefined
                ? undefined
                : patch.birthDate === null
                  ? null
                  : new Date(`${patch.birthDate}T00:00:00Z`),
            isBlocked: patch.isBlocked,
          },
        });
        if (patch.isBlocked) {
          // signs her out everywhere: refresh is refused for a blocked account anyway
          await tx.refreshToken.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: this.clock.now() },
          });
        }
        await this.audit.log(
          {
            actorId,
            entity: 'user',
            entityId: userId,
            action:
              patch.isBlocked === true ? 'block' : patch.isBlocked === false ? 'unblock' : 'update',
            before: {
              phone: before.phone,
              firstName: before.firstName,
              lastName: before.lastName,
              birthDate: before.birthDate,
              isBlocked: before.isBlocked,
            },
            after: patch,
          },
          tx,
        );
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw phoneTaken();
      throw err;
    }
    return this.detail(userId);
  }

  async bookings(userId: string, limit = 100) {
    const rows = await this.prisma.booking.findMany({
      where: { userId },
      include: {
        checkin: { select: { createdAt: true } },
        membership: { include: { type: { select: { nameRu: true } } } },
        session: {
          include: {
            classType: { select: { nameRu: true } },
            trainer: { include: { user: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
      orderBy: { session: { startsAt: 'desc' } },
      take: limit,
    });
    return rows.map((b) => ({
      id: b.id,
      status: b.status,
      source: b.source,
      membershipName: b.membership?.type.nameRu ?? null,
      checkedInAt: b.checkin?.createdAt.toISOString() ?? null,
      cancelledAt: b.cancelledAt?.toISOString() ?? null,
      session: {
        id: b.session.id,
        startsAt: b.session.startsAt.toISOString(),
        classTypeNameRu: b.session.classType.nameRu,
        trainerName: fullName(b.session.trainer.user) ?? '',
        status: b.session.status,
      },
    }));
  }

  async orders(userId: string) {
    const rows = await this.prisma.order.findMany({
      where: { userId },
      include: { membershipType: { select: { nameRu: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const sellers = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.soldById).filter((x): x is string => !!x) } },
      select: { id: true, firstName: true, lastName: true },
    });
    const sellerName = new Map(sellers.map((s) => [s.id, fullName(s)]));
    return rows.map((o) => toOrderDto(o, o.soldById ? (sellerName.get(o.soldById) ?? null) : null));
  }

  // ---------- notes ----------

  async addNote(clientId: string, body: string, authorId: string) {
    const exists = await this.prisma.user.count({ where: { id: clientId } });
    if (!exists) throw new AppException('NOT_FOUND', 'Client not found', HttpStatus.NOT_FOUND);
    const n = await this.prisma.clientNote.create({
      data: { clientId, authorId, body },
      include: { author: { select: { firstName: true, lastName: true } } },
    });
    return {
      id: n.id,
      body: n.body,
      authorName: fullName(n.author),
      createdAt: n.createdAt.toISOString(),
    };
  }

  async deleteNote(noteId: string, actorId: string) {
    const n = await this.prisma.clientNote.findUnique({ where: { id: noteId } });
    if (!n) throw new AppException('NOT_FOUND', 'Note not found', HttpStatus.NOT_FOUND);
    await this.prisma.clientNote.delete({ where: { id: noteId } });
    await this.audit.log({
      actorId,
      entity: 'client_note',
      entityId: noteId,
      action: 'delete',
      before: { clientId: n.clientId, body: n.body },
    });
  }

  // ---------- merge ----------

  /**
   * Merges a duplicate card into the main one: bookings, memberships (with their ledger),
   * orders, check-ins, waitlist entries, notes and goals move over; the duplicate is closed
   * (`merged_into_id`, no phone, signed out). Cannot be undone, so the admin sees both cards
   * side by side first. Refused when both were booked on the same class.
   */
  async merge(primaryId: string, duplicateId: string, comment: string, actorId: string) {
    if (primaryId === duplicateId) {
      throw new AppException('MERGE_NOT_ALLOWED', 'Same card', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    return this.prisma.$transaction(async (tx) => {
      // fixed lock order so two merges of the same pair cannot deadlock
      for (const id of [primaryId, duplicateId].sort()) await lockUser(tx, id);
      const [main, dup] = await Promise.all([
        tx.user.findUnique({ where: { id: primaryId }, include: { trainer: true } }),
        tx.user.findUnique({ where: { id: duplicateId }, include: { trainer: true } }),
      ]);
      if (!main || !dup)
        throw new AppException('NOT_FOUND', 'Client not found', HttpStatus.NOT_FOUND);
      if (main.deletedAt || dup.deletedAt || main.mergedIntoId || dup.mergedIntoId) {
        throw new AppException(
          'MERGE_NOT_ALLOWED',
          'Card is closed',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      if (dup.trainer || dup.roles.some((r) => r !== 'client')) {
        throw new AppException(
          'MERGE_NOT_ALLOWED',
          'A staff card cannot be merged away',
          HttpStatus.UNPROCESSABLE_ENTITY,
          { reason: 'staff' },
        );
      }
      const clash = await tx.booking.findMany({
        where: {
          userId: duplicateId,
          status: { in: ['booked', 'attended'] },
          session: {
            bookings: { some: { userId: primaryId, status: { in: ['booked', 'attended'] } } },
          },
        },
        select: { sessionId: true },
      });
      if (clash.length) {
        throw new AppException(
          'MERGE_NOT_ALLOWED',
          'Both cards are booked on the same class',
          HttpStatus.UNPROCESSABLE_ENTITY,
          { reason: 'same_session', sessionIds: clash.map((c) => c.sessionId) },
        );
      }
      // a waitlist place on a class the main card already waits for or is booked on is dropped
      await tx.waitlistEntry.updateMany({
        where: {
          userId: duplicateId,
          status: { in: ['waiting', 'offered'] },
          session: {
            OR: [
              { waitlist: { some: { userId: primaryId, status: { in: ['waiting', 'offered'] } } } },
              { bookings: { some: { userId: primaryId, status: { in: ['booked', 'attended'] } } } },
            ],
          },
        },
        data: { status: 'cancelled' },
      });
      const moved = { userId: primaryId };
      const bookings = await tx.booking.updateMany({ where: { userId: duplicateId }, data: moved });
      const memberships = await tx.membership.updateMany({
        where: { userId: duplicateId },
        data: moved,
      });
      const orders = await tx.order.updateMany({ where: { userId: duplicateId }, data: moved });
      const checkins = await tx.checkin.updateMany({ where: { userId: duplicateId }, data: moved });
      await tx.waitlistEntry.updateMany({ where: { userId: duplicateId }, data: moved });
      await tx.clientNote.updateMany({
        where: { clientId: duplicateId },
        data: { clientId: primaryId },
      });
      const dupGoals = await tx.userGoal.findMany({ where: { userId: duplicateId } });
      await tx.userGoal.createMany({
        data: dupGoals.map((g) => ({ userId: primaryId, goalId: g.goalId })),
        skipDuplicates: true,
      });
      await tx.userGoal.deleteMany({ where: { userId: duplicateId } });
      await tx.pushToken.deleteMany({ where: { userId: duplicateId } });
      await tx.refreshToken.updateMany({
        where: { userId: duplicateId, revokedAt: null },
        data: { revokedAt: this.clock.now() },
      });
      await tx.user.update({
        where: { id: duplicateId },
        data: {
          phone: null,
          altegioId: null,
          mergedIntoId: primaryId,
          deletedAt: this.clock.now(),
        },
      });
      // the main card takes what it lacks from the duplicate
      await tx.user.update({
        where: { id: primaryId },
        data: {
          phone: main.phone ?? dup.phone,
          firstName: main.firstName ?? dup.firstName,
          lastName: main.lastName ?? dup.lastName,
          birthDate: main.birthDate ?? dup.birthDate,
          altegioId: main.altegioId ?? dup.altegioId,
          consentPdAt: main.consentPdAt ?? dup.consentPdAt,
          consentPdVer: main.consentPdVer ?? dup.consentPdVer,
          // an answer about mailings given on the main card wins; otherwise the duplicate's
          ...(main.marketingConsentAt || main.marketingOptOutAt
            ? {}
            : {
                marketingConsentAt: dup.marketingConsentAt,
                marketingOptOutAt: dup.marketingOptOutAt,
              }),
        },
      });
      const result = {
        bookings: bookings.count,
        memberships: memberships.count,
        orders: orders.count,
        checkins: checkins.count,
      };
      await this.audit.log(
        {
          actorId,
          entity: 'user',
          entityId: primaryId,
          action: 'merge',
          before: {
            duplicateId,
            phone: dup.phone,
            firstName: dup.firstName,
            lastName: dup.lastName,
          },
          after: result,
          reason: comment,
        },
        tx,
      );
      return result;
    });
  }
}

export function toOrderDto(
  o: Prisma.OrderGetPayload<{ include: { membershipType: { select: { nameRu: true } } } }>,
  soldByName: string | null,
) {
  return {
    id: o.id,
    number: o.number,
    membershipTypeName: o.membershipType.nameRu,
    amountKzt: o.amountKzt,
    status: o.status,
    provider: o.provider,
    paidAt: o.paidAt?.toISOString() ?? null,
    soldByName,
    createdAt: o.createdAt.toISOString(),
  };
}
