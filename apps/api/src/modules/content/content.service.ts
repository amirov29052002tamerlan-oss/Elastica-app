import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AppConfig,
  LEGAL_KINDS,
  type LegalKind,
  type bannerSchema,
  type classTypeSchema,
  type legalDocumentSchema,
  type trainerSchema,
} from '@elastica/shared';
import type { z } from 'zod';
import { Clock } from '../../common/clock.js';
import { ENV, type Env } from '../../config/env.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';

/**
 * Public, read-only content for the client app: the rules it shows (never the whole settings
 * table), legal texts, banners and the catalogs behind the schedule filters.
 */
@Injectable()
export class ContentService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async appConfig(): Promise<AppConfig> {
    const [s, branches, legal] = await Promise.all([
      this.settings.get(),
      this.prisma.branch.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' } }),
      this.latestLegal(),
    ]);
    return {
      timezone: s.timezone,
      bookingWindowDays: s.booking_window_days,
      bookingCloseMinutes: s.booking_close_minutes,
      freeCancelHours: s.free_cancel_hours,
      lateCancelBurns: s.late_cancel_burns,
      checkinOpenMin: s.checkin_open_min,
      checkinCloseMin: s.checkin_close_min,
      checkinMode: s.checkin_mode,
      geoCheckEnabled: s.geo_check_enabled,
      waitlistEnabled: s.waitlist_enabled,
      paymentProvider: this.env.PAYMENT_PROVIDER,
      onlineSaleEnabled: s.online_sale_enabled,
      paymentManual: this.env.PAYMENT_PROVIDER === 'kaspi_manual',
      contacts: {
        phone: s.studio_contacts.phone,
        whatsapp: s.studio_contacts.whatsapp,
        instagram: s.studio_contacts.instagram,
        twoGisUrl: s.studio_contacts.two_gis_url,
      },
      minAppVersion: s.min_app_version,
      appStoreUrl: s.app_store_url,
      googlePlayUrl: s.google_play_url,
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        address: b.address,
        timezone: b.timezone,
        lat: b.lat === null ? null : Number(b.lat),
        lng: b.lng === null ? null : Number(b.lng),
      })),
      legal: legal.map((d) => ({ kind: d.kind as LegalKind, version: d.version })),
    };
  }

  /** Latest published version of each kind of legal text. */
  private async latestLegal() {
    const rows = await this.prisma.legalDocument.findMany({
      where: { kind: { in: [...LEGAL_KINDS] }, publishedAt: { lte: this.clock.now() } },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    });
    const seen = new Set<string>();
    return rows.filter((r) => !seen.has(r.kind) && seen.add(r.kind));
  }

  async legal(kind: string): Promise<z.infer<typeof legalDocumentSchema>> {
    const doc = (await this.latestLegal()).find((d) => d.kind === kind);
    if (!doc) throw new AppException('NOT_FOUND', 'Document not found', HttpStatus.NOT_FOUND);
    return {
      kind: doc.kind as LegalKind,
      version: doc.version,
      bodyRu: doc.bodyRu,
      bodyKk: doc.bodyKk,
      publishedAt: doc.publishedAt?.toISOString() ?? null,
    };
  }

  async banners(branchId?: string): Promise<Array<z.infer<typeof bannerSchema>>> {
    const now = this.clock.now();
    const rows = await this.prisma.banner.findMany({
      where: {
        AND: [
          { OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [{}])] },
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      orderBy: [{ sort: 'asc' }, { createdAt: 'desc' }],
    });
    return rows.map((b) => ({
      id: b.id,
      titleRu: b.titleRu,
      titleKk: b.titleKk,
      imageUrl: b.imageUrl,
      link: b.link,
    }));
  }

  async classTypes(): Promise<Array<z.infer<typeof classTypeSchema>>> {
    const rows = await this.prisma.classType.findMany({
      where: { isArchived: false },
      include: { goals: { select: { goal: { select: { code: true } } } } },
      orderBy: { nameRu: 'asc' },
    });
    return rows.map((c) => ({
      id: c.id,
      nameRu: c.nameRu,
      nameKk: c.nameKk,
      descriptionRu: c.descriptionRu,
      descriptionKk: c.descriptionKk,
      color: c.color,
      imageUrl: c.imageUrl,
      level: c.level,
      goals: c.goals.map((g) => g.goal.code),
    }));
  }

  async trainers(): Promise<Array<z.infer<typeof trainerSchema>>> {
    const rows = await this.prisma.trainer.findMany({
      where: { isActive: true },
      include: {
        user: { select: { firstName: true, lastName: true } },
        classTypes: { select: { classTypeId: true } },
      },
      orderBy: { user: { firstName: 'asc' } },
    });
    return rows.map((t) => ({
      id: t.id,
      firstName: t.user.firstName,
      lastName: t.user.lastName,
      photoUrl: t.photoUrl,
      bioRu: t.bioRu,
      bioKk: t.bioKk,
      classTypeIds: t.classTypes.map((c) => c.classTypeId),
    }));
  }
}
