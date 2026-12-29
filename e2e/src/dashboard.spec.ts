import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { putRows, userRow } from './indexed-db';

// The dashboard totals over known earnings on a real IndexedDB: one of each source this month, and
// one last month that must stay out of this month's total.

// The tenth of March, so the month's "per day" average divides by 10.
const NOW = new Date('2026-03-10T12:00:00');
const at = (day: string) => new Date(`2026-${day}T12:00:00`).getTime();

const EARNINGS = {
  goals: [
    {
      id: 'goal-march',
      title: 'Finished a book',
      rewardValue: 100,
      status: 'COMPLETED',
      completedAt: at('03-02'),
      createdAt: at('03-01'),
    },
    {
      id: 'goal-february',
      title: 'Ran a half marathon',
      rewardValue: 400,
      status: 'COMPLETED',
      completedAt: at('02-15'),
      createdAt: at('02-01'),
    },
  ],
  dailyScores: [{ date: '2026-03-05', score: 8, rewardEarned: 50, streakAtThisDay: 1, createdAt: at('03-05') }],
  pomodoroSessions: [
    {
      id: 'session-march',
      durationMinutes: 25,
      engagementType: 'work',
      startTime: at('03-09'),
      endTime: at('03-09'),
      status: 'completed',
      rewardEarned: 25,
    },
  ],
  tasks: [
    {
      id: 'one-off',
      title: 'Renew passport',
      type: 'ONEOFF',
      rewardValue: 100,
      isCompleted: true,
      lastCompletedAt: at('03-10'),
      createdAt: at('02-28'),
    },
  ],
  dailyTaskCompletions: [
    {
      id: 'completion-march',
      taskId: 'daily-gone',
      date: '2026-03-10',
      difficultyId: 'easy',
      rewardEarned: 13,
      completedAt: at('03-10'),
    },
  ],
};

const stat = (page: Page, label: string) => page.locator('app-stat-card', { hasText: label }).locator('app-amount');

test('opens the daily task form and focus timer from Today', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('dashboard');
  const quickActions = page.getByRole('button', { name: 'Quick actions' });
  await quickActions.click();
  await page.getByRole('menuitem', { name: 'New daily task' }).click();
  await expect(page.locator('app-daily-task-form')).toBeVisible();
  await page.locator('app-bottom-nav').getByText('Today').click();
  await quickActions.click();
  await page.getByRole('menuitem', { name: 'Start focus' }).click();
  await expect(page.locator('app-timer-display')).toBeVisible();
});

test.describe('Dashboard totals', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await page.goto('dashboard');
    await expect(page.locator('app-stat-card').first()).toBeVisible();
    await putRows(page, { users: [userRow(12_345)], ...EARNINGS });
    await page.reload();
  });

  test('should show the balance and add up every source of this month', { tag: '@smoke' }, async ({ page }) => {
    await expect(page.locator('app-balance-widget app-amount')).toHaveText(/^12\s345\s*₴$/);
    await expect(page.locator('app-earnings-stats .month-label')).toHaveText('March 2026');
    // 100 + 50 + 25 + 13 + 100 ₴ over the 10 days so far rounds to 29 ₴/day.
    await expect(stat(page, 'Total earned')).toHaveText(/^288\s*₴$/);
    await expect(stat(page, 'Daily average')).toHaveText(/^29\s*₴\/day$/);
  });

  test('should distinguish daily and one-off task earnings in the same bar', async ({ page }) => {
    await page
      .locator('app-earnings-chart')
      .getByLabel(/^2026-03-10: 113\s*₴$/)
      .focus();
    const rows = page.locator('.chart-tooltip .tooltip-row');
    await expect(rows.filter({ hasText: 'One-off tasks' })).toContainText(/100\s*₴/);
    await expect(rows.filter({ hasText: 'Daily tasks' })).toContainText(/13\s*₴/);
  });

  test('should show last month on its own', async ({ page }) => {
    await page.getByRole('button', { name: 'Previous month' }).click();

    await expect(page.locator('app-earnings-stats .month-label')).toHaveText('February 2026');
    // 400 ₴ over all 28 days: 14,29 rounds to 14.
    await expect(stat(page, 'Total earned')).toHaveText(/^400\s*₴$/);
    await expect(stat(page, 'Daily average')).toHaveText(/^14\s*₴\/day$/);
  });

  test('should chart a range longer than 90 days week by week, up to its last day', async ({ page }) => {
    const filter = page.locator('app-period-filter');
    await filter.getByRole('radio', { name: 'Custom' }).click();
    await filter.getByPlaceholder('Start date').fill('1/1/2025');
    await filter.getByPlaceholder('End date').fill('3/10/2026');
    await filter.getByPlaceholder('End date').blur();

    const chart = page.locator('app-earnings-chart');
    await expect(chart.getByRole('heading', { name: 'Weekly earnings' })).toBeVisible();
    // Weeks run Monday to Sunday; the last one stops at the end of the range.
    await expect(chart.getByLabel(/^2026-02-09 – 2026-02-15: 400\s*₴$/)).toBeVisible();
    await expect(chart.getByLabel(/^2026-03-02 – 2026-03-08: 150\s*₴$/)).toBeVisible();
    await expect(chart.getByLabel(/^2026-03-09 – 2026-03-10: 138\s*₴$/)).toBeVisible();
  });
});

// In Chile, daylight saving time starts at midnight, so 6 September 2026 has no 00:00. A range that
// crosses that day must still reach its last day.
test.describe('Dashboard chart where DST starts at midnight', () => {
  test.use({ timezoneId: 'America/Santiago' });

  test('should keep the last day of a range that crosses the change', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-09-10T12:00:00-03:00'));
    await page.goto('dashboard');
    await expect(page.locator('app-stat-card').first()).toBeVisible();
    await putRows(page, {
      // A balance that no entry explains makes the app fill the ledger, which the chart reads.
      users: [userRow(1)],
      dailyTaskCompletions: [
        {
          id: 'completion-today',
          taskId: 'daily-gone',
          date: '2026-09-10',
          difficultyId: 'easy',
          rewardEarned: 13,
          completedAt: new Date('2026-09-10T09:00:00-03:00').getTime(),
        },
      ],
    });
    await page.reload();

    // The default 7 days: Friday 4 to Thursday 10 September.
    const chart = page.locator('app-earnings-chart');
    await expect(chart.locator('.chart-bar-group')).toHaveCount(7);
    await expect(chart.getByLabel(/^2026-09-10: 13\s*₴$/)).toBeVisible();
  });
});
