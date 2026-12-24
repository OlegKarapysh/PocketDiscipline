import { test, expect } from '@playwright/test';
import { openDialog } from './dialog';
import { readBalance, readStores } from './indexed-db';

test.describe('Goals Flow', () => {
  test('should navigate to goals page and show predefined goals', async ({ page }) => {
    await page.goto('goals');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Goals');
    await expect(page.locator('h2').first()).toContainText('Active goals');

    await expect(page.getByText('do 50 push-ups on fists')).toBeVisible();
    await expect(page.getByText('do 100 squats')).toBeVisible();
    await expect(page.getByText('do 12 pomodoro a day')).toBeVisible();
  });

  test('should add a new goal', { tag: '@smoke' }, async ({ page }) => {
    await page.goto('goals');

    const title = page.getByPlaceholder('e.g. Read a book');
    await openDialog(page.getByRole('button', { name: /Add Goal/i }), title);

    await title.fill('Playwright Test Goal');
    await page.locator('input[type="number"]').fill('500');

    await page.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByText('Playwright Test Goal')).toBeVisible();
    const card = page.locator('app-goal-item', { hasText: 'Playwright Test Goal' });
    await expect(card.locator('app-amount')).toHaveText(/\+500\s*₴/);
  });

  test('should add a goal on Enter in the form', async ({ page }) => {
    await page.goto('goals');
    const title = page.getByPlaceholder('e.g. Read a book');
    await openDialog(page.getByRole('button', { name: /Add Goal/i }), title);

    await page.locator('input[type="number"]').fill('500');
    await title.fill('Goal saved with Enter');
    await title.press('Enter');

    await expect(page.locator('app-goal-item', { hasText: 'Goal saved with Enter' })).toBeVisible();
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
  });

  test('should delete a goal only once the delete is confirmed, and leave the balance alone', async ({ page }) => {
    await page.goto('goals');
    const card = page.locator('app-goal-item', { hasText: 'do 100 squats' });
    const confirmDialog = page.locator('app-confirm-dialog');
    await expect(card).toBeVisible();
    const balance = await readBalance(page);

    await card.getByRole('button', { name: 'Delete' }).click();
    await confirmDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirmDialog).toBeHidden();
    await expect(card).toBeVisible();

    await card.getByRole('button', { name: 'Delete' }).click();
    await expect(confirmDialog).toContainText('do 100 squats');
    await confirmDialog.getByRole('button', { name: 'Delete' }).click();

    await expect(card).toBeHidden();
    await expect
      .poll(async () => (await readStores(page, ['goals']))['goals'].map((goal) => goal['title']))
      .not.toContain('do 100 squats');
    expect(await readBalance(page)).toBe(balance);
  });
});
