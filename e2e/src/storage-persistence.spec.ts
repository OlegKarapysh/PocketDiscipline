import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    persistRequests: number;
  }
}

const FIREFOX_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0';

// A browser that grants persistence when asked and remembers it, counting each request.
async function stubStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let persisted = false;
    window.persistRequests = 0;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persisted: () => Promise.resolve(persisted),
        persist: () => {
          window.persistRequests++;
          persisted = true;
          return Promise.resolve(true);
        },
      },
    });
  });
}

const persistRequests = (page: Page) => page.evaluate(() => window.persistRequests);

test.describe('Storage persistence', () => {
  test('asks a browser that decides silently at startup, without a tap', { tag: '@smoke' }, async ({ page }) => {
    await stubStorage(page);
    await page.goto('settings');

    await expect(page.getByText("Your browser keeps this data and won't clear it to free up space.")).toBeVisible();
    expect(await persistRequests(page)).toBe(1);
    await expect(page.getByRole('button', { name: 'Keep my data' })).toHaveCount(0);
  });

  test.describe('in Firefox, which shows a permission prompt', () => {
    test.use({ userAgent: FIREFOX_USER_AGENT });

    test('asks only when the user taps Keep my data', async ({ page }) => {
      await stubStorage(page);
      await page.goto('settings');

      await expect(page.getByText('Your browser may clear this data')).toBeVisible();
      expect(await persistRequests(page)).toBe(0);

      await page.getByRole('button', { name: 'Keep my data' }).click();

      await expect(page.getByText('Your browser keeps this data')).toBeVisible();
      expect(await persistRequests(page)).toBe(1);
    });
  });
});
