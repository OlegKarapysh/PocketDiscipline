import { expect, test } from '@playwright/test';

// Tagged for the production build: only there does the host answer an unknown URL with a copy of the app.
test('an unknown URL should open the dashboard', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('no-such-page');

  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page).toHaveTitle('Today · PocketDiscipline');
});

test('the component gallery should not be in the production build', { tag: '@smoke' }, async ({ page }, testInfo) => {
  test.skip(testInfo.config.metadata['production'] !== true, 'A dev build routes the gallery');

  await page.goto('design-system');

  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
});
