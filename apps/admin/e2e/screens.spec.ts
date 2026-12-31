import { expect, test } from '@playwright/test';
import { shot, state } from './helpers';

// Screenshots of the main screens in light and dark theme for the stage report.
// Runs only with SHOTS_DIR set.

test.use({ storageState: state('owner') });

const PAGES = [
  ['today', '/'],
  ['schedule', '/schedule'],
  ['clients', '/clients'],
  ['payments', '/payments'],
  ['catalog', '/catalog'],
  ['directory', '/directory'],
  ['settings', '/settings'],
  ['staff', '/staff'],
  ['kiosks', '/kiosk-devices'],
  ['altegio', '/altegio'],
] as const;

for (const scheme of ['light', 'dark'] as const) {
  test(`screens ${scheme}`, async ({ page }) => {
    test.skip(!process.env.SHOTS_DIR, 'SHOTS_DIR not set');
    await page.emulateMedia({ colorScheme: scheme });
    for (const [name, path] of PAGES) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await shot(page, `${name}-${scheme}`);
    }
  });
}
