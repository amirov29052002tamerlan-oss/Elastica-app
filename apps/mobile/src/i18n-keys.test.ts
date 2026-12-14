/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { resources } from '@elastica/shared';
import { describe, expect, it } from 'vitest';
import { pushRoute } from './lib/push-route';

// Every literal key passed to t('…') in the app exists in ru and kk (plural keys by base name).

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f: string) => {
    const p = join(dir, f);
    return statSync(p).isDirectory()
      ? files(p)
      : /\.tsx?$/.test(f) && !f.endsWith('.test.ts')
        ? [p]
        : [];
  });
}

function has(tree: unknown, key: string): boolean {
  const parts = key.split('.');
  const last = parts.pop()!;
  let node = tree as Record<string, unknown> | undefined;
  for (const p of parts) node = node?.[p] as Record<string, unknown> | undefined;
  if (!node) return false;
  return last in node || Object.keys(node).some((k) => k.startsWith(`${last}_`));
}

describe('i18n keys used in the app', () => {
  const root = join(__dirname, '..');
  const used = new Set<string>();
  for (const f of [...files(join(root, 'app')), ...files(join(root, 'src'))]) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g))
      used.add(m[1]!);
  }

  it('finds the keys', () => {
    expect(used.size).toBeGreaterThan(100);
  });

  it.each(['ru', 'kk'] as const)('all exist in %s', (lang) => {
    const missing = [...used].filter((k) => !has(resources[lang].translation, k));
    expect(missing).toEqual([]);
  });
});

describe('push notification routes', () => {
  it('opens the class, the membership or my bookings', () => {
    expect(pushRoute({ type: 'reminder', sessionId: 's1', bookingId: 'b1' })).toBe('/session/s1');
    expect(pushRoute({ type: 'visits_left_low', membershipId: 'm1' })).toBe('/membership/m1');
    expect(pushRoute({ type: 'booking_no_show', bookingId: 'b1' })).toBe('/bookings');
    expect(pushRoute({ type: 'unknown' })).toBeNull();
    expect(pushRoute(null)).toBeNull();
  });
});
