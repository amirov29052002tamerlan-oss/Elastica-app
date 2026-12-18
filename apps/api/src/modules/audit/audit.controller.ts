import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { auditPageSchema, auditQuerySchema, type AuditQuery } from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiZodQuery, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { PrismaService } from '../../prisma/prisma.service.js';

@ApiTags('admin-audit')
@ApiBearerAuth()
@Controller('admin')
export class AuditController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Who changed what and why, newest first. */
  @Get('audit')
  @Roles('admin')
  @ApiZodQuery(auditQuerySchema)
  @ApiZodResponse(auditPageSchema)
  async list(@Query(zp(auditQuerySchema)) q: AuditQuery) {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.entity ? { entity: q.entity } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.from || q.to
        ? {
            createdAt: {
              ...(q.from ? { gte: new Date(q.from) } : {}),
              ...(q.to ? { lt: new Date(q.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: { actor: { select: { firstName: true, lastName: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return {
      total,
      items: rows.map((r) => ({
        id: r.id,
        actorId: r.actorId,
        actorName: r.actor
          ? [r.actor.firstName, r.actor.lastName].filter(Boolean).join(' ') || null
          : null,
        entity: r.entity,
        entityId: r.entityId,
        action: r.action,
        before: r.before ?? null,
        after: r.after ?? null,
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }
}
