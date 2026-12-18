import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { AdminBanner, LegalKind, LegalVersion } from '@elastica/shared';
import type { z } from 'zod';
import type { bannerInputSchema, bannerPatchSchema, uploadRequestSchema } from '@elastica/shared';
import type { Banner } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import { AppException } from '../../common/errors/app-exception.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

const toBanner = (b: Banner): AdminBanner => ({
  id: b.id,
  branchId: b.branchId,
  titleRu: b.titleRu,
  titleKk: b.titleKk,
  imageUrl: b.imageUrl,
  link: b.link,
  startsAt: b.startsAt?.toISOString() ?? null,
  endsAt: b.endsAt?.toISOString() ?? null,
  sort: b.sort,
});

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

/** Banners of the app's home screen, legal texts with versions, image uploads to S3. */
@Injectable()
export class ContentAdminService {
  private readonly logger = new Logger(ContentAdminService.name);
  private s3?: S3Client;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ---------- banners ----------

  async banners() {
    const rows = await this.prisma.banner.findMany({
      orderBy: [{ sort: 'asc' }, { createdAt: 'desc' }],
    });
    return rows.map(toBanner);
  }

  async createBanner(input: z.infer<typeof bannerInputSchema>, actorId: string) {
    const b = await this.prisma.banner.create({
      data: {
        ...input,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
      },
    });
    await this.audit.log({
      actorId,
      entity: 'banner',
      entityId: b.id,
      action: 'create',
      after: input,
    });
    return toBanner(b);
  }

  async updateBanner(id: string, patch: z.infer<typeof bannerPatchSchema>, actorId: string) {
    const before = await this.prisma.banner.findUnique({ where: { id } });
    if (!before) throw new AppException('NOT_FOUND', 'Banner not found', HttpStatus.NOT_FOUND);
    const b = await this.prisma.banner.update({ where: { id }, data: this.bannerData(patch) });
    await this.audit.log({
      actorId,
      entity: 'banner',
      entityId: id,
      action: 'update',
      before: toBanner(before),
      after: patch,
    });
    return toBanner(b);
  }

  async deleteBanner(id: string, actorId: string) {
    const before = await this.prisma.banner.findUnique({ where: { id } });
    if (!before) throw new AppException('NOT_FOUND', 'Banner not found', HttpStatus.NOT_FOUND);
    await this.prisma.banner.delete({ where: { id } });
    await this.audit.log({
      actorId,
      entity: 'banner',
      entityId: id,
      action: 'delete',
      before: toBanner(before),
    });
  }

  private bannerData(input: Partial<z.infer<typeof bannerInputSchema>>) {
    const date = (v: string | null | undefined) =>
      v === undefined ? undefined : v === null ? null : new Date(v);
    return { ...input, startsAt: date(input.startsAt), endsAt: date(input.endsAt) };
  }

  // ---------- legal texts ----------

  async legalVersions(): Promise<LegalVersion[]> {
    const rows = await this.prisma.legalDocument.findMany({
      orderBy: [{ kind: 'asc' }, { createdAt: 'desc' }],
    });
    return rows.map((d) => ({
      id: d.id,
      kind: d.kind as LegalKind,
      version: d.version,
      bodyRu: d.bodyRu,
      bodyKk: d.bodyKk,
      publishedAt: d.publishedAt?.toISOString() ?? null,
      createdAt: d.createdAt.toISOString(),
    }));
  }

  /**
   * A new version of a legal text, published now. Old versions stay: a consent records the
   * version the client accepted. The version is the studio date, with a suffix for a second
   * edit on the same day.
   */
  async publishLegal(kind: LegalKind, bodyRu: string, bodyKk: string, actorId: string) {
    const now = this.clock.now();
    const day = now.toISOString().slice(0, 10);
    const sameDay = await this.prisma.legalDocument.count({
      where: { kind, version: { startsWith: day } },
    });
    const version = sameDay ? `${day}.${sameDay + 1}` : day;
    const d = await this.prisma.legalDocument.create({
      data: { kind, version, bodyRu, bodyKk, publishedAt: now },
    });
    await this.audit.log({
      actorId,
      entity: 'legal_document',
      entityId: d.id,
      action: 'publish',
      after: { kind, version },
    });
    return {
      id: d.id,
      kind,
      version,
      bodyRu,
      bodyKk,
      publishedAt: now.toISOString(),
      createdAt: d.createdAt.toISOString(),
    };
  }

  // ---------- uploads ----------

  /**
   * A presigned PUT URL for one image (5 minutes). The browser uploads straight to S3, the API
   * never proxies the bytes; Content-Type and Content-Length are part of the signature.
   */
  async uploadTicket(req: z.infer<typeof uploadRequestSchema>) {
    if (!this.env.S3_PUBLIC_URL) {
      throw new AppException(
        'UPLOAD_UNAVAILABLE',
        'S3_PUBLIC_URL is not set',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    this.s3 ??= new S3Client({
      endpoint: this.env.S3_ENDPOINT,
      region: this.env.S3_REGION,
      forcePathStyle: true,
      credentials: { accessKeyId: this.env.S3_ACCESS_KEY, secretAccessKey: this.env.S3_SECRET_KEY },
    });
    const key = `${req.kind}/${randomUUID()}.${EXT[req.contentType]}`;
    const uploadUrl = await getSignedUrl(
      this.s3,
      new PutObjectCommand({
        Bucket: this.env.S3_BUCKET,
        Key: key,
        ContentType: req.contentType,
        ContentLength: req.size,
      }),
      { expiresIn: 300 },
    );
    return { uploadUrl, publicUrl: `${this.env.S3_PUBLIC_URL.replace(/\/$/, '')}/${key}` };
  }
}
