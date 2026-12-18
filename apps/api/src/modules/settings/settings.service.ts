import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { type Settings, settingsSchema, resolveSettings } from '@elastica/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { AppException } from '../../common/errors/app-exception.js';
import type { Tx } from '../../common/db/tx.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

/**
 * Business rules from the `settings` table over the defaults in packages/shared.
 * A branch row overrides the global one. Read on every use: the owner changes rules
 * in the admin without a release, and the table is tiny.
 */
@Injectable()
export class SettingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async get(branchId?: string | null, tx: Tx = this.prisma): Promise<Settings> {
    const rows = await tx.setting.findMany({
      where: { OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])] },
      select: { key: true, value: true, branchId: true },
    });
    // global first, branch rows last so they win
    rows.sort((a, b) => Number(a.branchId !== null) - Number(b.branchId !== null));
    return resolveSettings(rows);
  }

  /** Owner changes rules. Unknown keys or bad values are rejected; every change is audited. */
  async update(
    patch: Record<string, unknown>,
    actorId: string,
    branchId: string | null = null,
  ): Promise<Settings> {
    const unknown = Object.keys(patch).filter((k) => !(k in settingsSchema.shape));
    if (unknown.length) {
      throw new AppException('VALIDATION_FAILED', 'Unknown settings', HttpStatus.BAD_REQUEST, {
        keys: unknown,
      });
    }
    const current = await this.get(branchId);
    const next = settingsSchema.parse({ ...current, ...patch });
    await this.prisma.$transaction(async (tx) => {
      for (const key of Object.keys(patch) as Array<keyof Settings>) {
        // a nullable setting (e.g. kaspi_manual_url) is stored as JSON null
        const value = (next[key] ?? Prisma.JsonNull) as
          Prisma.InputJsonValue | typeof Prisma.JsonNull;
        const existing = await tx.setting.findFirst({ where: { key, branchId } });
        if (existing) await tx.setting.update({ where: { id: existing.id }, data: { value } });
        else await tx.setting.create({ data: { key, value, branchId } });
        await this.audit.log(
          {
            actorId,
            entity: 'setting',
            entityId: branchId ? `${branchId}:${key}` : key,
            action: 'update',
            before: { value: current[key] },
            after: { value },
          },
          tx,
        );
      }
    });
    return next;
  }
}
