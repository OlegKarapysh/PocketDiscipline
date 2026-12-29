import { test, expect } from '@playwright/test';
import { openDialog } from './dialog';

test.describe('Delete all data', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('goals');
    const title = page.getByPlaceholder('e.g. Read a book');
    await openDialog(page.getByRole('button', { name: /Add Goal/i }), title);
    await title.fill('Goal to be deleted');
    await page.locator('input[type="number"]').fill('500');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Goal to be deleted')).toBeVisible();
    await page.goto('settings');
  });

  test('should keep the data when the user cancels', async ({ page }) => {
    await page.getByRole('button', { name: 'Delete all data' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

    await expect(page).toHaveURL(/\/settings$/);
    await page.goto('goals');
    await expect(page.getByText('Goal to be deleted')).toBeVisible();
  });

  test(
    'should delete user data, restore the defaults and go home without reloading',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.evaluate(() => {
        (window as unknown as { survivesNavigation: boolean }).survivesNavigation = true;
      });

      await page.getByRole('button', { name: 'Delete all data' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();

      await expect(page).toHaveURL(/\/dashboard$/);
      expect(
        await page.evaluate(() => (window as unknown as { survivesNavigation?: boolean }).survivesNavigation),
      ).toBe(true);

      await page.getByRole('link', { name: /Goals/i }).first().click();
      await expect(page.getByText('do 100 squats')).toBeVisible();
      await expect(page.getByText('Goal to be deleted')).toHaveCount(0);
    },
  );
});
