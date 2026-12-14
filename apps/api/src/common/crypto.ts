import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

// AES-256-GCM for secrets stored in the DB (branches.qr_secret_enc).
// Format: base64(iv[12] | tag[16] | ciphertext). Key: 32 bytes, base64, from env.

export function encryptSecret(plain: Buffer, keyB64: string): string {
  const key = Buffer.from(keyB64, 'base64');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

export function decryptSecret(payloadB64: string, keyB64: string): Buffer {
  const key = Buffer.from(keyB64, 'base64');
  const raw = Buffer.from(payloadB64, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
}

/** SHA-256 hex, for device tokens and other values compared by hash only. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
