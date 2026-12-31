// Draws the icon set from one letter in the app's colors: a placeholder until the studio sends its
// logo. With a logo, replace the files in assets/ (same names and sizes) or MARK below.
//   pnpm --filter @elastica/mobile icons
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const store = fileURLToPath(new URL('../store/graphics/', import.meta.url));
await mkdir(assets, { recursive: true });
await mkdir(store, { recursive: true });
const font = (
  await readFile(require.resolve('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'))
).toString('base64');

// packages/shared/src/theme/tokens.ts
const ACCENT = '#9C4F6B';
const ACCENT_DARK = '#E3A3BA';
const CREAM = '#FBF7F4';
const TEXT = '#2B2523';

/** The mark: «E» with a stretched arc under it. Drawn on a 100 × 100 field. */
const mark = (color) => `
  <text x="50" y="62" text-anchor="middle" font-family="Inter" font-weight="600" font-size="62" fill="${color}">E</text>
  <path d="M 24 74 Q 50 92 76 74" fill="none" stroke="${color}" stroke-width="5.5" stroke-linecap="round"/>`;
/** `scale`: share of the canvas taken by the 100 × 100 field. */
const icon = (size, color, scale) => {
  const s = (size * scale) / 100;
  const o = (size - 100 * s) / 2;
  return `<svg width="${size}" height="${size}" style="display:block"><g transform="translate(${o} ${o}) scale(${s})">${mark(color)}</g></svg>`;
};

const files = [
  [`${assets}icon.png`, 1024, 1024, ACCENT, icon(1024, CREAM, 0.86)],
  [`${assets}icon-dark.png`, 1024, 1024, null, icon(1024, ACCENT_DARK, 0.86)],
  [`${assets}icon-tinted.png`, 1024, 1024, '#000000', icon(1024, '#FFFFFF', 0.86)],
  // Android cuts the adaptive icon to any shape: everything stays inside the middle 66 %
  [`${assets}adaptive-foreground.png`, 1024, 1024, null, icon(1024, CREAM, 0.6)],
  [`${assets}splash.png`, 600, 600, null, icon(600, ACCENT, 1)],
  [`${assets}splash-dark.png`, 600, 600, null, icon(600, ACCENT_DARK, 1)],
  // Android shows only the shape of this one, in white
  [`${assets}notification-icon.png`, 96, 96, null, icon(96, '#FFFFFF', 1.1)],
  [`${store}google-play-icon.png`, 512, 512, ACCENT, icon(512, CREAM, 0.86)],
  ...[
    ['ru', 'Растяжка и фитнес рядом', 'Расписание, запись и абонемент в одном приложении'],
    ['kk', 'Созылу мен фитнес жаныңызда', 'Кесте, жазылу және абонемент бір қолданбада'],
  ].map(([lang, title, text]) => [
    `${store}google-play-feature-${lang}.png`,
    1024,
    500,
    CREAM,
    `<div style="display:flex;align-items:center;gap:56px;height:500px;padding:0 72px;box-sizing:border-box;font-family:Inter;color:${TEXT}">
      <div style="background:${ACCENT};border-radius:56px;flex:none">${icon(260, CREAM, 0.86)}</div>
      <div><div style="font-size:64px;color:${ACCENT}">Elastica</div>
      <div style="font-size:40px;line-height:1.2;margin-top:8px">${title}</div>
      <div style="font-size:26px;line-height:1.4;margin-top:16px;opacity:.75">${text}</div></div></div>`,
  ]),
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [path, width, height, background, body] of files) {
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<style>@font-face{font-family:Inter;font-weight:100 900;src:url(data:font/ttf;base64,${font})}
     body{margin:0;overflow:hidden;background:${background ?? 'transparent'}}</style>${body}`,
  );
  await page.evaluate('document.fonts.ready');
  await page.screenshot({ path, omitBackground: !background });
}
await browser.close();
console.warn(`${files.length} files written`);
