import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Role, StaffMember } from '@elastica/shared';
import { Clock } from '../../common/clock.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

const STAFF: Role[] = ['trainer', 'admin', 'owner'];

/** Staff and their roles; only the owner changes them. */
@Injectable()
export class StaffService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(): Promise<StaffMember[]> {
    const rows = await this.prisma.user.findMany({
      where: { roles: { hasSome: STAFF }, deletedAt: null },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return rows.map((u) => ({
      userId: u.id,
      phone: u.phone,
      firstName: u.firstName,
      lastName: u.lastName,
      roles: u.roles,
    }));
  }

  /** Gives staff roles to the card with this phone, creating it if needed. */
  async add(
    input: { phone: string; firstName: string; lastName: string; roles: Role[] },
    actorId: string,
  ) {
    const existing = await this.prisma.user.findUnique({ where: { phone: input.phone } });
    const user =
      existing ??
      (await this.prisma.user.create({
        data: {
          phone: input.phone,
          firstName: input.firstName,
          lastName: input.lastName,
          roles: ['client'],
        },
      }));
    if (user.deletedAt) throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    const keep = user.roles.filter((r) => !STAFF.includes(r));
    return this.setRoles(
      user.id,
      [...new Set([...keep, ...user.roles.filter((r) => STAFF.includes(r)), ...input.roles])],
      actorId,
    );
  }

  /**
   * Replaces the staff roles of a user (the client role stays). The last owner cannot lose
   * the role. The user's sessions are signed out so the new roles apply at the next login.
   */
  async setRoles(userId: string, staffRoles: Role[], actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      // one owner change at a time: two owners cannot remove each other at once
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('staff_roles', 0))`;
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user || user.deletedAt)
        throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
      const next = [
        ...new Set<Role>([
          ...user.roles.filter((r) => !STAFF.includes(r)),
          ...staffRoles.filter((r) => STAFF.includes(r)),
        ]),
      ];
      if (!next.includes('client') && !next.some((r) => STAFF.includes(r))) next.push('client');
      if (user.roles.includes('owner') && !next.includes('owner')) {
        const owners = await tx.user.count({ where: { roles: { has: 'owner' }, deletedAt: null } });
        if (owners <= 1) {
          throw new AppException(
            'LAST_OWNER',
            'The last owner keeps the role',
            HttpStatus.CONFLICT,
          );
        }
      }
      const updated = await tx.user.update({
        where: { id: userId },
        data: { roles: { set: next } },
      });
      const changed = [...user.roles].sort().join() !== [...next].sort().join();
      if (changed) {
        await tx.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: this.clock.now() },
        });
        await this.audit.log(
          {
            actorId,
            entity: 'user',
            entityId: userId,
            action: 'set_roles',
            before: { roles: user.roles },
            after: { roles: next },
          },
          tx,
        );
      }
      return {
        userId: updated.id,
        phone: updated.phone,
        firstName: updated.firstName,
        lastName: updated.lastName,
        roles: updated.roles,
      };
    });
  }
}
