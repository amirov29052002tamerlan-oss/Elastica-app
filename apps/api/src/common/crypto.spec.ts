import { randomBytes } from 'node:crypto';
import { decryptSecret, encryptSecret } from './crypto.js';

describe('secret encryption', () => {
  const key = randomBytes(32).toString('base64');

  it('round-trips', () => {
    const secret = randomBytes(32);
    expect(decryptSecret(encryptSecret(secret, key), key).equals(secret)).toBe(true);
  });

  it('fails with another key', () => {
    const enc = encryptSecret(randomBytes(32), key);
    expect(() => decryptSecret(enc, randomBytes(32).toString('base64'))).toThrow();
  });
});
