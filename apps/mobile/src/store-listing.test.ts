import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = new URL('../store/listing/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, dir), 'utf8').trim();

// characters; App Store keywords are counted in bytes
const LIMITS: Record<string, number> = {
  name: 30,
  subtitle: 30,
  short: 80,
  promo: 170,
  description: 4000,
  'whats-new': 500,
};

describe('store listing', () => {
  for (const lang of ['ru', 'kk']) {
    it(`${lang}: every text fits the store limit`, () => {
      for (const file of readdirSync(new URL(`${lang}/`, dir))) {
        const field = file.replace('.txt', '');
        const text = read(`${lang}/${file}`);
        const size = field === 'keywords' ? Buffer.byteLength(text) : [...text].length;
        expect(size, `${lang}/${file}`).toBeGreaterThan(0);
        expect(size, `${lang}/${file}`).toBeLessThanOrEqual(
          field === 'keywords' ? 100 : LIMITS[field]!,
        );
      }
    });
  }

  it('Apple keywords are longer than two characters and do not repeat the name', () => {
    const name = `${read('ru/name.txt')} ${read('ru/subtitle.txt')}`.toLowerCase();
    for (const k of read('ru/keywords.txt').split(',')) {
      expect(k.length).toBeGreaterThan(2);
      expect(name.split(/[^а-яa-z]+/)).not.toContain(k);
    }
  });
});
