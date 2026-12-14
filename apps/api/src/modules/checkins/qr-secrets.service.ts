import { hkdfSync } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { decryptSecret } from '../../common/crypto.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';

/**
 * HMAC secrets of QR tokens, only on the server. The kiosk secret is per branch
 * (branches.qr_secret_enc, AES-GCM with QR_SECRET_ENC_KEY); the client one is derived from
 * that key. Decrypted secrets are cached in memory.
 */
@Injectable()
export class QrSecretsService {
  private readonly cache = new Map<string, Buffer>();
  private clientKey?: Buffer;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async branchSecret(branchId: string): Promise<Buffer | null> {
    const hit = this.cache.get(branchId);
    if (hit) return hit;
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: { qrSecretEnc: true },
    });
    if (!branch) return null;
    const secret = decryptSecret(branch.qrSecretEnc, this.env.QR_SECRET_ENC_KEY);
    this.cache.set(branchId, secret);
    return secret;
  }

  clientSecret(): Buffer {
    this.clientKey ??= Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(this.env.QR_SECRET_ENC_KEY, 'base64'),
        Buffer.alloc(0),
        'elastica-client-qr-v1',
        32,
      ),
    );
    return this.clientKey;
  }
}
