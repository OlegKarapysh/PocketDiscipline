import { test, expect } from '@playwright/test';

test('keeps the custom period tappable after selecting a score on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('daily-scores');
  await page.getByRole('button', { name: 'Score 9' }).click();
  await expect(page.getByRole('button', { name: 'Save score' })).toBeVisible();
  await page.getByRole('radio', { name: 'Custom' }).click({ timeout: 5000 });
  await expect(page.getByPlaceholder('Start date')).toBeVisible();
});

test.describe('Daily Scores Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-09-10T12:00:00'));
  });

  test('should navigate to daily scores page and render all components without freezing', async ({ page }) => {
    await page.goto('daily-scores');

    await expect(page.locator('mat-spinner')).not.toBeVisible();

    await expect(page.locator('.stats-container')).toBeVisible();
    await expect(page.getByText('Average score (7 days)')).toBeVisible();
    await expect(page.getByText('Current streak')).toBeVisible();

    await expect(page.locator('app-period-filter')).toBeVisible();
    await expect(page.locator('app-scores-chart')).toBeVisible();
    await expect(page.locator('app-scores-chart .chart-bar-group')).toHaveCount(7);

    await page.locator('app-period-filter').getByRole('radio', { name: '14 days' }).click();
    await expect(page.getByText('Average score (14 days)')).toBeVisible();
    await expect(page.locator('app-scores-chart .chart-bar-group')).toHaveCount(14);

    await expect(page.getByText("Today's score")).toBeVisible();
    const scoreButtons = page.locator('.scale-buttons .score-btn');
    await expect(scoreButtons).toHaveCount(10);
  });

  test(
    'should navigate via sidenav menu and submit a daily score successfully',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.goto('dashboard');

      await page.getByRole('link', { name: 'Daily Scores' }).click();
      await expect(page).toHaveURL(/.*daily-scores/);

      await expect(page.locator('mat-spinner')).not.toBeVisible();

      await page.getByRole('button', { name: 'Score 10' }).click();

      const submitButton = page.getByRole('button', { name: 'Save score' });
      await expect(submitButton).toBeVisible();
      await submitButton.click();

      await expect(page.locator('.success-message')).toBeVisible();
      await expect(page.locator('.success-message')).toContainText(
        'Score saved. You earned 500 ₴. High-score streak: 1',
      );

      await expect(page.locator('.readonly-container')).toBeVisible();
      await expect(page.locator('.readonly-score-num')).toHaveText('10');
      await expect(page.getByText('Score set for today')).toBeVisible();

      await expect(page.locator('.stat-value.streak')).toHaveText('1');
    },
  );

  test('should chart a range longer than 90 days week by week', async ({ page }) => {
    await page.goto('daily-scores');
    const filter = page.locator('app-period-filter');
    await filter.getByRole('radio', { name: 'Custom' }).click();
    await filter.getByPlaceholder('Start date').fill('1/1/2025');
    await filter.getByPlaceholder('End date').fill('6/30/2025');
    await filter.getByPlaceholder('End date').blur();

    const chart = page.locator('app-scores-chart');
    await expect(chart.getByRole('heading', { name: 'Weekly average scores' })).toBeVisible();
    // Wednesday 1 January to Sunday 5 January, then 26 weeks from Monday 6 January to Monday 30 June.
    await expect(chart.locator('.chart-bar-group')).toHaveCount(27);
    await expect(chart.getByLabel('2025-06-30: No score')).toBeVisible();
  });
});
