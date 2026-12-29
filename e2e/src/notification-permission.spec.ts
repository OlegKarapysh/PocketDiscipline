import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    permissionRequests: number;
  }
}

async function stubNotifications(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let permission: NotificationPermission = 'default';
    window.permissionRequests = 0;
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => permission });
    Notification.requestPermission = () => {
      window.permissionRequests++;
      permission = 'granted';
      return Promise.resolve(permission);
    };
  });
}

const permissionRequests = (page: Page) => page.evaluate(() => window.permissionRequests);

test.describe('Notification permission', () => {
  test.beforeEach(async ({ page }) => {
    await stubNotifications(page);
  });

  test('is asked for from Settings, not at startup', { tag: '@smoke' }, async ({ page }) => {
    await page.goto('settings');
    const reminder = page.getByRole('switch', { name: 'Daily score reminder' });
    await expect(reminder).not.toBeChecked();
    expect(await permissionRequests(page)).toBe(0);

    await reminder.click();

    await expect(reminder).toBeChecked();
    expect(await permissionRequests(page)).toBe(1);
  });

  test('can be granted while the reminder stays off, also after a reload', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Notification, 'permission', { configurable: true, value: 'granted' });
    });
    await page.goto('settings');
    const reminder = page.getByRole('switch', { name: 'Daily score reminder' });
    await expect(reminder).toBeChecked();

    await reminder.click();
    await expect(reminder).not.toBeChecked();
    await page.reload();

    await expect(reminder).toBeVisible();
    await expect(reminder).not.toBeChecked();
  });

  test('is asked for when a pomodoro starts, not when the page opens', async ({ page }) => {
    await page.goto('pomodoro');
    const start = page.locator('app-timer-controls button.start');
    await expect(start).toBeEnabled();
    expect(await permissionRequests(page)).toBe(0);

    await start.click();

    await expect.poll(() => permissionRequests(page)).toBe(1);
  });
});
