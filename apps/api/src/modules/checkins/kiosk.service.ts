import { randomBytes, randomInt } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import {
  type KioskCheckinDto,
  type KioskDeviceDto,
  type KioskInfo,
  type KioskPairingCodeDto,
  type KioskPairResult,
  type QrTokenDto,
  shortName,
} from '@elastica/shared';
import type { KioskDevice } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import { sha256 } from '../../common/crypto.js';
import { isUniqueViolation } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { enforceRateLimit } from '../../common/rate-limit/rate-limit.js';
import { REDIS } from '../../common/redis/redis.module.js';
import { MINUTE, studioDayRange } from '../../common/time/studio-time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { CheckinEvents } from './checkin-events.js';
import { signKioskToken } from './qr-token.js';
import { QrSecretsService } from './qr-secrets.service.js';

/** How long a pairing code can be typed on the tablet. */
export const PAIRING_TTL_MIN = 10;
/** Wrong pairing codes allowed per IP per minute. */
export const PAIRING_ATTEMPTS_PER_MIN = 10;
/** last_seen_at is written at most this often per device. */
const SEEN_EVERY_MS = MINUTE;

export interface AuthKiosk {
  deviceId: string;
  branchId: string;
  name: string;
}

export function toKioskDeviceDto(d: KioskDevice, now: Date): KioskDeviceDto {
  return {
    id: d.id,
    branchId: d.branchId,
    name: d.name,
    isActive: d.isActive,
    pairedAt: d.pairedAt?.toISOString() ?? null,
    lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
    pairingExpiresAt:
      d.pairingCodeHash && d.pairingExpiresAt && d.pairingExpiresAt > now
        ? d.pairingExpiresAt.toISOString()
        : null,
    createdAt: d.createdAt.toISOString(),
  };
}

/**
 * Kiosk tablets at the front desk (CLAUDE.md, «QR-отметка посещения», point 1): an admin adds
 * a device and gets a one-time code, the tablet types it on /kiosk and receives its own token
 * (only a SHA-256 of it is stored). The tablet then shows a rotating QR and the check-in feed.
 */
@Injectable()
export class KioskService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(QrSecretsService) private readonly secrets: QrSecretsService,
    @Inject(CheckinEvents) private readonly events: CheckinEvents,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // ---------- staff: devices ----------

  async create(actorId: string, input: { branchId: string; name: string }) {
    const branch = await this.prisma.branch.findUnique({ where: { id: input.branchId } });
    if (!branch) throw new AppException('NOT_FOUND', 'Branch not found', HttpStatus.NOT_FOUND);
    const device = await this.prisma.kioskDevice.create({
      data: {
        branchId: branch.id,
        name: input.name,
        // unusable until paired: nobody knows the preimage
        deviceTokenHash: sha256(randomBytes(32).toString('base64url')),
      },
    });
    await this.audit.log({
      actorId,
      entity: 'kiosk_device',
      entityId: device.id,
      action: 'create',
      after: { branchId: branch.id, name: input.name },
    });
    return this.newPairingCode(actorId, device.id, { audit: false });
  }

  async list(branchId?: string) {
    const now = this.clock.now();
    const rows = await this.prisma.kioskDevice.findMany({
      where: branchId ? { branchId } : {},
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map((d) => toKioskDeviceDto(d, now));
  }

  /** A fresh one-time code; pairing with it replaces the token of a tablet paired before. */
  async newPairingCode(
    actorId: string,
    deviceId: string,
    opts: { audit?: boolean } = {},
  ): Promise<KioskPairingCodeDto> {
    const device = await this.prisma.kioskDevice.findUnique({ where: { id: deviceId } });
    if (!device) throw new AppException('NOT_FOUND', 'Device not found', HttpStatus.NOT_FOUND);
    if (!device.isActive) {
      throw new AppException('KIOSK_REVOKED', 'Device is revoked', HttpStatus.CONFLICT);
    }
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + PAIRING_TTL_MIN * MINUTE);
    for (let attempt = 0; ; attempt++) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      try {
        const updated = await this.prisma.kioskDevice.update({
          where: { id: device.id },
          data: { pairingCodeHash: sha256(`pair:${code}`), pairingExpiresAt: expiresAt },
        });
        if (opts.audit !== false) {
          await this.audit.log({
            actorId,
            entity: 'kiosk_device',
            entityId: device.id,
            action: 'pairing_code',
          });
        }
        return {
          device: toKioskDeviceDto(updated, now),
          pairingCode: code,
          pairingExpiresAt: expiresAt.toISOString(),
        };
      } catch (err) {
        // the same code is pending for another device: draw again
        if (isUniqueViolation(err) && attempt < 5) continue;
        throw err;
      }
    }
  }

  async revoke(actorId: string, deviceId: string, reason?: string) {
    const device = await this.prisma.kioskDevice.findUnique({ where: { id: deviceId } });
    if (!device) throw new AppException('NOT_FOUND', 'Device not found', HttpStatus.NOT_FOUND);
    const updated = await this.prisma.kioskDevice.update({
      where: { id: deviceId },
      data: { isActive: false, pairingCodeHash: null, pairingExpiresAt: null },
    });
    await this.audit.log({
      actorId,
      entity: 'kiosk_device',
      entityId: deviceId,
      action: 'revoke',
      reason: reason ?? null,
    });
    await this.events.deviceRevoked({ deviceId });
    return toKioskDeviceDto(updated, this.clock.now());
  }

  // ---------- tablet ----------

  /** The tablet exchanges a one-time code for its device token. */
  async pair(code: string, ip: string): Promise<KioskPairResult> {
    await enforceRateLimit(this.redis, `kiosk-pair:${ip}`, PAIRING_ATTEMPTS_PER_MIN, 60);
    const now = this.clock.now();
    const device = await this.prisma.kioskDevice.findUnique({
      where: { pairingCodeHash: sha256(`pair:${code}`) },
    });
    if (!device || !device.isActive || !device.pairingExpiresAt || device.pairingExpiresAt <= now) {
      throw new AppException(
        'PAIRING_CODE_INVALID',
        'Pairing code is wrong or expired',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const deviceToken = randomBytes(32).toString('base64url');
    // conditional update: a code works once even when two tablets type it at the same time
    const claimed = await this.prisma.kioskDevice.updateMany({
      where: { id: device.id, pairingCodeHash: device.pairingCodeHash },
      data: {
        deviceTokenHash: sha256(deviceToken),
        pairingCodeHash: null,
        pairingExpiresAt: null,
        pairedAt: now,
        lastSeenAt: now,
      },
    });
    if (!claimed.count) {
      throw new AppException('PAIRING_CODE_INVALID', 'Pairing code already used');
    }
    await this.audit.log({
      actorId: null,
      entity: 'kiosk_device',
      entityId: device.id,
      action: 'paired',
    });
    return {
      deviceToken,
      kiosk: await this.info({ deviceId: device.id, branchId: device.branchId, name: device.name }),
    };
  }

  /** Device behind an X-Kiosk-Token header, or an error. */
  async authenticate(token: string | undefined): Promise<AuthKiosk> {
    if (!token) {
      throw new AppException('UNAUTHORIZED', 'Kiosk token missing', HttpStatus.UNAUTHORIZED);
    }
    const device = await this.prisma.kioskDevice.findUnique({
      where: { deviceTokenHash: sha256(token) },
    });
    if (!device) {
      throw new AppException('UNAUTHORIZED', 'Kiosk token invalid', HttpStatus.UNAUTHORIZED);
    }
    if (!device.isActive) {
      throw new AppException('KIOSK_REVOKED', 'Device is revoked', HttpStatus.FORBIDDEN);
    }
    const now = this.clock.now();
    if (!device.lastSeenAt || now.getTime() - device.lastSeenAt.getTime() > SEEN_EVERY_MS) {
      await this.prisma.kioskDevice.update({
        where: { id: device.id },
        data: { lastSeenAt: now },
      });
    }
    return { deviceId: device.id, branchId: device.branchId, name: device.name };
  }

  async info(k: AuthKiosk): Promise<KioskInfo> {
    const branch = await this.prisma.branch.findUniqueOrThrow({ where: { id: k.branchId } });
    const s = await this.settings.get(k.branchId);
    return {
      deviceId: k.deviceId,
      deviceName: k.name,
      branchId: branch.id,
      branchName: branch.name,
      timezone: s.timezone,
      checkinMode: s.checkin_mode,
      qrRotateSec: s.qr_rotate_sec,
    };
  }

  /** The QR to show now: replaced every `qr_rotate_sec`, accepted for `qr_token_ttl_sec`. */
  async issueQr(k: AuthKiosk): Promise<QrTokenDto> {
    const s = await this.settings.get(k.branchId);
    const secret = await this.secrets.branchSecret(k.branchId);
    if (!secret) throw new AppException('NOT_FOUND', 'Branch not found', HttpStatus.NOT_FOUND);
    const now = this.clock.now();
    const issuedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
    return {
      token: signKioskToken({ branchId: k.branchId, deviceId: k.deviceId }, issuedAt, secret),
      issuedAt: issuedAt.toISOString(),
      refreshAt: new Date(issuedAt.getTime() + s.qr_rotate_sec * 1000).toISOString(),
      expiresAt: new Date(issuedAt.getTime() + s.qr_token_ttl_sec * 1000).toISOString(),
    };
  }

  /** Today's check-ins in the branch, newest first, for the feed under the QR. */
  async feed(k: AuthKiosk, limit = 20): Promise<KioskCheckinDto[]> {
    const s = await this.settings.get(k.branchId);
    const [from, to] = studioDayRange(this.clock.now(), s.timezone);
    const rows = await this.prisma.checkin.findMany({
      where: { branchId: k.branchId, createdAt: { gte: from, lt: to } },
      include: {
        user: { select: { firstName: true, lastName: true } },
        booking: { include: { session: { include: { classType: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((c) => ({
      checkinId: c.id,
      displayName: shortName(c.user.firstName, c.user.lastName),
      classTypeNameRu: c.booking.session.classType.nameRu,
      classTypeNameKk: c.booking.session.classType.nameKk,
      sessionStartsAt: c.booking.session.startsAt.toISOString(),
      method: c.method,
      at: c.createdAt.toISOString(),
    }));
  }
}
