import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    permissionRequests: number;
  }
}

// A browser whose user has not decided about notifications yet and allows them when asked.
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
    const turnOn = page.getByRole('button', { name: 'Turn on daily score reminder' });
    await expect(turnOn).toBeVisible();
    expect(await permissionRequests(page)).toBe(0);

    await turnOn.click();

    await expect(page.getByText('Reminder on.')).toBeVisible();
    await expect(turnOn).toHaveCount(0);
    expect(await permissionRequests(page)).toBe(1);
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
