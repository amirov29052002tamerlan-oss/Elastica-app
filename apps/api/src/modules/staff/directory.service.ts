import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  AdminBranch,
  AdminClassType,
  AdminGoal,
  AdminRoom,
  AdminTrainer,
} from '@elastica/shared';
import type { z } from 'zod';
import type {
  branchInputSchema,
  branchPatchSchema,
  classTypeInputSchema,
  classTypePatchSchema,
  goalInputSchema,
  goalPatchSchema,
  roomInputSchema,
  roomPatchSchema,
  trainerInputSchema,
  trainerPatchSchema,
} from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { encryptSecret } from '../../common/crypto.js';
import { isUniqueViolation } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

const notFound = (what: string) =>
  new AppException('NOT_FOUND', `${what} not found`, HttpStatus.NOT_FOUND);

const classTypeInclude = { goals: { select: { goalId: true } } } as const;
type ClassTypeRow = Prisma.ClassTypeGetPayload<{ include: typeof classTypeInclude }>;
const toClassType = (c: ClassTypeRow): AdminClassType => ({
  id: c.id,
  nameRu: c.nameRu,
  nameKk: c.nameKk,
  descriptionRu: c.descriptionRu,
  descriptionKk: c.descriptionKk,
  whatToBringRu: c.whatToBringRu,
  whatToBringKk: c.whatToBringKk,
  color: c.color,
  imageUrl: c.imageUrl,
  level: c.level,
  goalIds: c.goals.map((g) => g.goalId),
  isArchived: c.isArchived,
});

const trainerInclude = {
  user: { select: { phone: true, firstName: true, lastName: true } },
  classTypes: { select: { classTypeId: true } },
} as const;
type TrainerRow = Prisma.TrainerGetPayload<{ include: typeof trainerInclude }>;
const toTrainer = (t: TrainerRow): AdminTrainer => ({
  id: t.id,
  userId: t.userId,
  phone: t.user.phone,
  firstName: t.user.firstName,
  lastName: t.user.lastName,
  bioRu: t.bioRu,
  bioKk: t.bioKk,
  photoUrl: t.photoUrl,
  classTypeIds: t.classTypes.map((c) => c.classTypeId),
  isActive: t.isActive,
});

type BranchRow = Prisma.BranchGetPayload<object>;
const toBranch = (b: BranchRow): AdminBranch => ({
  id: b.id,
  name: b.name,
  address: b.address,
  timezone: b.timezone,
  lat: b.lat === null ? null : Number(b.lat),
  lng: b.lng === null ? null : Number(b.lng),
  isActive: b.isActive,
  altegioLocationId: b.altegioId,
});

/** API field `altegioLocationId` is the `altegio_id` column of the branch. */
function branchData<T extends { altegioLocationId?: string | null }>(input: T) {
  const { altegioLocationId, ...rest } = input;
  return altegioLocationId === undefined ? rest : { ...rest, altegioId: altegioLocationId };
}

/**
 * Directories of the studio: class types, client goals, trainers, rooms, branches.
 * Nothing is deleted (sessions and memberships point at these rows): rows are hidden with
 * isArchived / isActive.
 */
@Injectable()
export class DirectoryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private log(
    actorId: string,
    entity: string,
    entityId: string,
    action: string,
    after: unknown,
    before?: unknown,
  ) {
    return this.audit.log({ actorId, entity, entityId, action, before, after });
  }

  // ---------- class types ----------

  async classTypes() {
    const rows = await this.prisma.classType.findMany({
      include: classTypeInclude,
      orderBy: [{ isArchived: 'asc' }, { nameRu: 'asc' }],
    });
    return rows.map(toClassType);
  }

  async createClassType(input: z.infer<typeof classTypeInputSchema>, actorId: string) {
    const { goalIds, ...data } = input;
    const c = await this.prisma.classType.create({
      data: { ...data, goals: { create: goalIds.map((goalId) => ({ goalId })) } },
      include: classTypeInclude,
    });
    await this.log(actorId, 'class_type', c.id, 'create', input);
    return toClassType(c);
  }

  async updateClassType(id: string, patch: z.infer<typeof classTypePatchSchema>, actorId: string) {
    const before = await this.prisma.classType.findUnique({
      where: { id },
      include: classTypeInclude,
    });
    if (!before) throw notFound('Class type');
    const { goalIds, ...data } = patch;
    const c = await this.prisma.$transaction(async (tx) => {
      if (goalIds) {
        await tx.classTypeGoal.deleteMany({ where: { classTypeId: id } });
        await tx.classTypeGoal.createMany({
          data: goalIds.map((goalId) => ({ classTypeId: id, goalId })),
        });
      }
      return tx.classType.update({ where: { id }, data, include: classTypeInclude });
    });
    await this.log(actorId, 'class_type', id, 'update', patch, toClassType(before));
    return toClassType(c);
  }

  // ---------- goals ----------

  async goals(): Promise<AdminGoal[]> {
    const rows = await this.prisma.goal.findMany({ orderBy: [{ sort: 'asc' }, { code: 'asc' }] });
    return rows.map((g) => ({
      id: g.id,
      code: g.code,
      nameRu: g.nameRu,
      nameKk: g.nameKk,
      sort: g.sort,
      isActive: g.isActive,
    }));
  }

  async createGoal(input: z.infer<typeof goalInputSchema>, actorId: string) {
    try {
      const g = await this.prisma.goal.create({ data: input });
      await this.log(actorId, 'goal', g.id, 'create', input);
      return { ...input, id: g.id };
    } catch (err) {
      if (isUniqueViolation(err))
        throw new AppException('CONFLICT', 'Goal code exists', HttpStatus.CONFLICT);
      throw err;
    }
  }

  async updateGoal(id: string, patch: z.infer<typeof goalPatchSchema>, actorId: string) {
    const before = await this.prisma.goal.findUnique({ where: { id } });
    if (!before) throw notFound('Goal');
    try {
      const g = await this.prisma.goal.update({ where: { id }, data: patch });
      await this.log(actorId, 'goal', id, 'update', patch, before);
      return {
        id: g.id,
        code: g.code,
        nameRu: g.nameRu,
        nameKk: g.nameKk,
        sort: g.sort,
        isActive: g.isActive,
      };
    } catch (err) {
      if (isUniqueViolation(err))
        throw new AppException('CONFLICT', 'Goal code exists', HttpStatus.CONFLICT);
      throw err;
    }
  }

  // ---------- trainers ----------

  async trainers() {
    const rows = await this.prisma.trainer.findMany({
      include: trainerInclude,
      orderBy: [{ isActive: 'desc' }, { user: { lastName: 'asc' } }],
    });
    return rows.map(toTrainer);
  }

  /**
   * A trainer is a user with the trainer role and a trainer profile. An existing card with
   * this phone (she may be a client too) gets the role; otherwise a new user is created.
   */
  async createTrainer(input: z.infer<typeof trainerInputSchema>, actorId: string) {
    const t = await this.prisma.$transaction(async (tx) => {
      let user = await tx.user.findUnique({
        where: { phone: input.phone },
        include: { trainer: true },
      });
      if (user?.trainer) {
        throw new AppException('CONFLICT', 'Already a trainer', HttpStatus.CONFLICT, {
          trainerId: user.trainer.id,
        });
      }
      if (user) {
        user = await tx.user.update({
          where: { id: user.id },
          data: {
            roles: { set: [...new Set([...user.roles, 'trainer' as const])] },
            firstName: user.firstName ?? input.firstName,
            lastName: user.lastName ?? input.lastName,
          },
          include: { trainer: true },
        });
      } else {
        user = await tx.user.create({
          data: {
            phone: input.phone,
            firstName: input.firstName,
            lastName: input.lastName,
            roles: ['client', 'trainer'],
          },
          include: { trainer: true },
        });
      }
      return tx.trainer.create({
        data: {
          userId: user.id,
          bioRu: input.bioRu,
          bioKk: input.bioKk,
          photoUrl: input.photoUrl,
          isActive: input.isActive,
          classTypes: { create: input.classTypeIds.map((classTypeId) => ({ classTypeId })) },
        },
        include: trainerInclude,
      });
    });
    await this.log(actorId, 'trainer', t.id, 'create', input);
    return toTrainer(t);
  }

  async updateTrainer(id: string, patch: z.infer<typeof trainerPatchSchema>, actorId: string) {
    const before = await this.prisma.trainer.findUnique({ where: { id }, include: trainerInclude });
    if (!before) throw notFound('Trainer');
    const { classTypeIds, firstName, lastName, ...data } = patch;
    const t = await this.prisma.$transaction(async (tx) => {
      if (firstName !== undefined || lastName !== undefined) {
        await tx.user.update({ where: { id: before.userId }, data: { firstName, lastName } });
      }
      if (classTypeIds) {
        await tx.trainerClassType.deleteMany({ where: { trainerId: id } });
        await tx.trainerClassType.createMany({
          data: classTypeIds.map((classTypeId) => ({ trainerId: id, classTypeId })),
        });
      }
      return tx.trainer.update({ where: { id }, data, include: trainerInclude });
    });
    await this.log(actorId, 'trainer', id, 'update', patch, toTrainer(before));
    return toTrainer(t);
  }

  // ---------- rooms ----------

  async rooms(branchId?: string): Promise<AdminRoom[]> {
    const rows = await this.prisma.room.findMany({
      where: branchId ? { branchId } : {},
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      branchId: r.branchId,
      name: r.name,
      defaultCapacity: r.defaultCapacity,
      isActive: r.isActive,
    }));
  }

  async createRoom(input: z.infer<typeof roomInputSchema>, actorId: string) {
    const branch = await this.prisma.branch.count({ where: { id: input.branchId } });
    if (!branch) throw notFound('Branch');
    const r = await this.prisma.room.create({ data: input });
    await this.log(actorId, 'room', r.id, 'create', input);
    return { ...input, id: r.id };
  }

  async updateRoom(id: string, patch: z.infer<typeof roomPatchSchema>, actorId: string) {
    const before = await this.prisma.room.findUnique({ where: { id } });
    if (!before) throw notFound('Room');
    const r = await this.prisma.room.update({ where: { id }, data: patch });
    await this.log(actorId, 'room', id, 'update', patch, before);
    return {
      id: r.id,
      branchId: r.branchId,
      name: r.name,
      defaultCapacity: r.defaultCapacity,
      isActive: r.isActive,
    };
  }

  // ---------- branches ----------

  async branches() {
    const rows = await this.prisma.branch.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return rows.map(toBranch);
  }

  async createBranch(input: z.infer<typeof branchInputSchema>, actorId: string) {
    assertTimeZone(input.timezone);
    const b = await this.prisma.branch
      .create({
        data: {
          ...branchData(input),
          qrSecretEnc: encryptSecret(randomBytes(32), this.env.QR_SECRET_ENC_KEY),
        },
      })
      .catch(altegioLocationTaken);
    await this.log(actorId, 'branch', b.id, 'create', input);
    return toBranch(b);
  }

  async updateBranch(id: string, patch: z.infer<typeof branchPatchSchema>, actorId: string) {
    if (patch.timezone) assertTimeZone(patch.timezone);
    const before = await this.prisma.branch.findUnique({ where: { id } });
    if (!before) throw notFound('Branch');
    const b = await this.prisma.branch
      .update({ where: { id }, data: branchData(patch) })
      .catch(altegioLocationTaken);
    await this.log(actorId, 'branch', id, 'update', patch, toBranch(before));
    return toBranch(b);
  }
}

/** Two branches cannot point at the same Altegio location. */
function altegioLocationTaken(err: unknown): never {
  if (isUniqueViolation(err)) {
    throw new AppException(
      'IN_USE',
      'Altegio location is used by another branch',
      HttpStatus.CONFLICT,
      {
        field: 'altegioLocationId',
      },
    );
  }
  throw err;
}

function assertTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    throw new AppException('VALIDATION_FAILED', 'Unknown time zone', HttpStatus.BAD_REQUEST, {
      timezone: tz,
    });
  }
}
