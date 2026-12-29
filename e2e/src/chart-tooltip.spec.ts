import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { Rows } from './indexed-db';
import { putRows, userRow } from './indexed-db';

// A bar's tooltip opens next to the pointer, or on a phone where the bar was tapped. The outermost
// bars sit at the screen's edges, and a bar low on the screen leaves little room below it, yet the
// whole tooltip has to stay on screen, also when the window narrows while it is open.

const NOW = new Date('2026-10-29T12:00:00');
const at = (date: string) => new Date(`${date}T12:00:00`).getTime();
// The first and last days of the default 7-day range. They earn from every source, so the earnings
// tooltip is at its tallest.
const DAYS = ['2026-10-23', '2026-10-29'];

const ROWS: Rows = {
  goals: DAYS.map((date) => ({
    id: `goal-${date}`,
    title: 'Finished a book',
    rewardValue: 100,
    status: 'COMPLETED',
    completedAt: at(date),
    createdAt: at(date),
  })),
  dailyScores: DAYS.map((date) => ({ date, score: 9, rewardEarned: 50, streakAtThisDay: 1, createdAt: at(date) })),
  pomodoroSessions: DAYS.map((date) => ({
    id: `session-${date}`,
    durationMinutes: 25,
    engagementType: 'work',
    startTime: at(date),
    endTime: at(date),
    status: 'completed',
    rewardEarned: 25,
  })),
  tasks: DAYS.map((date) => ({
    id: `task-${date}`,
    title: 'One-off',
    type: 'ONEOFF',
    rewardValue: 10,
    isCompleted: true,
    lastCompletedAt: at(date),
    createdAt: at(date),
  })),
  dailyTaskCompletions: DAYS.map((date) => ({
    id: `completion-${date}`,
    taskId: 'daily-gone',
    date,
    difficultyId: 'easy',
    rewardEarned: 13,
    completedAt: at(date),
  })),
  // The first and last of the last 30 days. Seven digits make the spending tooltip at its widest.
  withdrawals: ['2026-09-30', '2026-10-29'].map((date) => ({
    id: `withdrawal-${date}`,
    title: 'New laptop',
    amount: 9_999_999,
    categoryId: 'gone',
    date,
    timestamp: at(date),
  })),
};

// Put the bar's foot at the bottom edge of the scrollable area.
async function scrollBarToFloor(bar: Locator): Promise<void> {
  await bar.evaluate((group) => {
    const hitbox = group.querySelector('.bar-hitbox')?.getBoundingClientRect();
    if (!hitbox) throw new Error('the bar is not rendered');
    const scroller = group.closest('.scroller');
    if (!scroller) throw new Error('the scroller is not rendered');
    scroller.scrollBy(0, hitbox.bottom - scroller.getBoundingClientRect().bottom);
  });
}

// The foot of the bar, relative to its group: the lowest point a tooltip can open from.
async function barFoot(bar: Locator): Promise<{ x: number; y: number }> {
  const group = await bar.boundingBox();
  const hitbox = await bar.locator('.bar-hitbox').boundingBox();
  if (!group || !hitbox) throw new Error('the bar is not rendered');
  return { x: hitbox.x - group.x + hitbox.width / 2, y: hitbox.y - group.y + hitbox.height - 4 };
}

async function expectOnScreen(page: Page, element: Locator): Promise<void> {
  const box = await element.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error('the tooltip is not rendered');
  expect(box.x, 'left edge').toBeGreaterThanOrEqual(0);
  expect(box.y, 'top edge').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'right edge').toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height, 'bottom edge').toBeLessThanOrEqual(viewport.height);
}

interface ChartCase {
  name: string;
  path: string;
  selector: string;
  barCount: number;
  // What the tooltips of the first and the last bar name.
  ends: string[];
  open?: (page: Page) => Promise<void>;
}

const CHARTS: ChartCase[] = [
  { name: 'earnings', path: 'dashboard', selector: 'app-earnings-chart', barCount: 7, ends: DAYS },
  { name: 'scores', path: 'daily-scores', selector: 'app-scores-chart', barCount: 7, ends: DAYS },
  { name: 'pomodoro', path: 'pomodoro', selector: 'app-pomodoro-history-chart', barCount: 7, ends: DAYS },
  {
    name: 'spending',
    path: 'rewards',
    selector: 'app-spending-trend-chart',
    barCount: 30,
    ends: ['30 Sep', '29 Oct'],
    open: async (page) => {
      await page.getByRole('tab', { name: /Analytics/ }).click();
      await page.getByRole('radio', { name: 'Last 30 days' }).click();
    },
  },
];

const BARS = [
  { name: 'first', index: 0 },
  { name: 'last', index: -1 },
];

async function seed(page: Page): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.goto('dashboard');
  await expect(page.locator('app-balance-widget')).toBeVisible();
  // A balance that no entry explains makes the app fill the ledger, which the chart reads, from these rows.
  await putRows(page, { users: [userRow(1)], ...ROWS });
}

test.describe('Chart tooltip on a phone-width screen', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test.beforeEach(async ({ page }) => {
    await seed(page);
  });

  for (const chart of CHARTS) {
    for (const bar of BARS) {
      test(`should keep the ${chart.name} tooltip on screen for the ${bar.name} bar`, async ({ page }) => {
        await page.goto(chart.path);
        await chart.open?.(page);
        const chartElement = page.locator(chart.selector);
        const bars = chartElement.locator('.chart-bar-group');
        await expect(bars).toHaveCount(chart.barCount);

        await scrollBarToFloor(bars.nth(bar.index));
        await bars.nth(bar.index).hover({ position: await barFoot(bars.nth(bar.index)) });

        const tooltip = chartElement.locator('.chart-tooltip');
        await expect(tooltip).toBeVisible();
        await expectOnScreen(page, tooltip);
      });
    }
  }
});

test.describe('Chart tooltip on a touch screen', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await seed(page);
  });

  for (const chart of CHARTS) {
    test(`should open the ${chart.name} tooltip with one tap and close it with another`, async ({ page }) => {
      await page.goto(chart.path);
      await chart.open?.(page);
      const chartElement = page.locator(chart.selector);
      const bars = chartElement.locator('.chart-bar-group');
      const tooltip = chartElement.locator('.chart-tooltip');
      await expect(bars).toHaveCount(chart.barCount);

      await bars.last().tap({ position: await barFoot(bars.last()) });
      await expect(tooltip).toContainText(chart.ends[1]);

      await bars.first().tap({ position: await barFoot(bars.first()) });
      await expect(tooltip).toContainText(chart.ends[0]);

      await bars.first().tap({ position: await barFoot(bars.first()) });
      await expect(tooltip).toBeHidden();
    });
  }
});

test.describe('Chart tooltip when the window narrows', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('should move a tooltip that is open back on screen', async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await page.goto('daily-scores');
    const chart = page.locator('app-scores-chart');
    // Keyboard focus keeps the tooltip open while the window changes under it.
    await chart.locator('.chart-bar-group').nth(-2).focus();
    await page.keyboard.press('Tab');
    const tooltip = chart.locator('.chart-tooltip');
    await expect(tooltip).toBeVisible();

    await page.setViewportSize({ width: 600, height: 800 });

    await expect(tooltip).toBeVisible();
    await expect(() => expectOnScreen(page, tooltip)).toPass();
  });
});
