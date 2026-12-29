import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { openDialog } from './dialog';
import { putRows, readBalance, readStores } from './indexed-db';

// A whole session on a real IndexedDB, without waiting for it: the page's clock is fast-forwarded
// past the end, and the earned amount must reach the stored balance.

// The default session: 25 minutes of work.
const SESSION = '25:00';

async function completeSession(page: Page): Promise<void> {
  if (!page.url().includes('/pomodoro')) {
    await page.goto('pomodoro');
  }
  const start = page.getByRole('button', { name: /^Start/ });
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.clock.fastForward(SESSION);
}

test.describe('Pomodoro', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-10T09:00:00') });
  });

  test('should pay a completed session into the balance', { tag: '@smoke' }, async ({ page }) => {
    await page.goto('pomodoro');
    await expect(page.getByRole('button', { name: /^Start/ })).toBeEnabled();
    const balance = await readBalance(page);

    await completeSession(page);

    // A work session pays 100 ₴ until the rate is changed in Settings.
    const celebration = page.locator('app-celebration-dialog');
    await expect(celebration).toContainText('Pomodoro complete');
    await expect(celebration.locator('app-amount')).toHaveText(/^\+100\s*₴$/);
    await expect.poll(() => readBalance(page)).toBe(balance + 100);
    const { pomodoroSessions } = await readStores(page, ['pomodoroSessions']);
    expect(pomodoroSessions).toEqual([expect.objectContaining({ status: 'completed', rewardEarned: 100 })]);
  });

  test('should pay a session that ended while the app was closed on the page that opens next', async ({ page }) => {
    await page.goto('tasks');
    await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();
    const balance = await readBalance(page);
    await putRows(page, {
      pomodoroSessions: [
        {
          id: 'left-running',
          durationMinutes: 25,
          engagementType: 'work',
          startTime: new Date('2026-03-10T08:00:00').getTime(),
          status: 'active',
        },
      ],
    });

    await page.goto('goals');

    await expect(page.locator('app-celebration-dialog app-amount')).toHaveText(/^\+100\s*₴$/);
    await expect.poll(() => readBalance(page)).toBe(balance + 100);
  });

  test('should run one session at a time across two tabs', async ({ page, context }) => {
    const other = await context.newPage();
    await other.goto('tasks');
    await expect(other.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();
    const third = await context.newPage();
    await third.goto('pomodoro');
    const thirdStart = third.getByRole('button', { name: /^Start/ });
    await expect(thirdStart).toBeEnabled();
    await page.goto('pomodoro');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();

    // A tab that was open on another page shows the running session on the Pomodoro page.
    await other.getByRole('link', { name: 'Pomodoro' }).first().click();
    await expect(other.getByRole('button', { name: 'Stop' })).toBeVisible();

    // A tab that still offers Start joins the running session rather than starting a second one.
    await thirdStart.click();
    await expect(third.getByText('A session is already running.')).toBeVisible();
    await expect(third.getByRole('button', { name: 'Stop' })).toBeVisible();
    const { pomodoroSessions } = await readStores(page, ['pomodoroSessions']);
    expect(pomodoroSessions).toEqual([expect.objectContaining({ status: 'active' })]);
  });

  test('should pay the work rate set in Settings', async ({ page }) => {
    await page.goto('settings');
    const row = page.getByRole('button', { name: 'Pomodoro rewards' });
    await expect(row).toHaveText(/Work\s*100\s*₴\s*·\s*Study\s*125\s*₴/);
    const dialog = page.locator('app-pomodoro-rewards-dialog');
    const work = dialog.getByLabel('Work');
    await openDialog(row, work);
    await expect(work).toHaveValue('100');
    await expect(dialog.getByLabel('Study')).toHaveValue('125');
    await work.fill('40');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Pomodoro rewards saved.')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(row).toHaveText(/Work\s*40\s*₴/);
    const balance = await readBalance(page);

    await completeSession(page);

    await expect(page.locator('app-celebration-dialog app-amount')).toHaveText(/^\+40\s*₴$/);
    await expect.poll(() => readBalance(page)).toBe(balance + 40);
  });

  test('should pay the default study rate for a study session', async ({ page }) => {
    await page.goto('pomodoro');
    await expect(page.getByRole('button', { name: /^Start/ })).toBeEnabled();
    const balance = await readBalance(page);

    await page.getByRole('radio', { name: 'Study' }).click();

    await completeSession(page);

    const celebration = page.locator('app-celebration-dialog');
    await expect(celebration).toContainText('Pomodoro complete');
    await expect(celebration.locator('app-amount')).toHaveText(/^\+125\s*₴$/);
    await expect.poll(() => readBalance(page)).toBe(balance + 125);
    const { pomodoroSessions } = await readStores(page, ['pomodoroSessions']);
    expect(pomodoroSessions).toEqual([expect.objectContaining({ status: 'completed', rewardEarned: 125 })]);
  });
});

// Spec 005, User Story 3: the compact page on the smallest phone the app supports.
test.describe('Pomodoro on a phone', () => {
  test.use({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });

  // The Today card of spec 013 and the gap above it: about 120px of figures on one wrapping row.
  const TODAY_CARD_ROOM = 136;

  // Check the visible part of each control at both ends of the scroll range.
  async function expectControlsClear(page: Page): Promise<void> {
    const scroller = page.locator('.scroller');
    const maxScroll = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight);
    const targets = page
      .locator('main')
      .locator(
        'button, [role="radio"], app-timer-display, .value, .summary, .note, app-pomodoro-stats > *, ' +
          'app-pomodoro-history .empty, app-pomodoro-history-chart',
      );

    for (const scrollTop of [0, maxScroll]) {
      await scroller.evaluate((el, top) => el.scrollTo(0, top), scrollTop);
      const blocked = await targets.evaluateAll((elements) =>
        elements
          .filter((element) => {
            if (element.matches(':disabled')) return false;
            const rect = element.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            const y = rect.top + rect.height / 2;
            const scroller = element.closest('.scroller')!.getBoundingClientRect();
            if (y < scroller.top || y >= scroller.bottom) return false;
            return !element.contains(document.elementFromPoint(x, y));
          })
          .map((element) => element.textContent),
      );
      expect(blocked).toEqual([]);
    }
  }

  // SC-004: room under the timer card for the Today card, on the first screen.
  async function expectRoomForToday(page: Page): Promise<void> {
    const card = await page
      .locator('app-section-card')
      .filter({ has: page.locator('app-timer-display') })
      .boundingBox();
    const nav = await page.locator('app-bottom-nav').boundingBox();
    if (!card || !nav) throw new Error('The page did not render');
    expect(card.y + card.height + TODAY_CARD_ROOM).toBeLessThanOrEqual(nav.y);
  }

  test('should count down inside a ring that fits the longest time and the first screen', async ({ page }) => {
    // A running clock would leave these exact times on screen for only a second.
    await page.clock.setFixedTime(new Date(2026, 9, 30, 10));
    await page.goto('pomodoro');
    const start = page.getByRole('button', { name: /^Start/ });
    await expect(start).toBeEnabled();
    const ring = page.locator('app-timer-display app-progress-ring');
    await expect(ring).toHaveCount(0);

    const increase = page.getByRole('button', { name: 'Increase duration' });
    for (let minutes = 25; minutes < 120; minutes += 5) {
      await increase.click();
    }
    await start.click();
    await expect(ring).toHaveText('120:00');
    await expectRoomForToday(page);

    // Each corner of the time stays clear of the 8px stroke.
    const [circle, time] = await Promise.all([ring.boundingBox(), ring.locator('.time').boundingBox()]);
    if (!circle || !time) throw new Error('The ring did not render');
    const corner = Math.hypot(time.width / 2, time.height / 2);
    expect(corner).toBeLessThan(circle.width / 2 - 8);

    await page.clock.setFixedTime(new Date(2026, 9, 30, 10, 30));
    await expect(ring).toHaveText('90:00');
    await expect(ring.locator('mat-progress-spinner')).toHaveAttribute('aria-valuenow', '75');
  });

  test('should set up, start and stop a session with taps only', async ({ page }) => {
    await page.goto('pomodoro');
    const start = page.getByRole('button', { name: /^Start/ });
    await expect(start).toBeEnabled();

    // Scenario 1 and SC-004: one card right below the title, with room under it for the Today card.
    const card = page.locator('app-section-card').filter({ has: page.locator('app-timer-display') });
    for (const part of [page.locator('app-timer-display'), page.getByRole('radio', { name: 'Work' }), start]) {
      await expect(card.locator(part)).toBeVisible();
    }
    const header = await page.locator('app-page-header').boundingBox();
    const cardBox = await card.boundingBox();
    if (!header || !cardBox) throw new Error('The page did not render');
    expect(cardBox.y - (header.y + header.height)).toBeLessThanOrEqual(24);
    await expectRoomForToday(page);

    // Scenario 2: both types side by side, one tap, no list.
    const work = page.getByRole('radio', { name: 'Work' });
    const study = page.getByRole('radio', { name: 'Study' });
    await study.click();
    await expect(study).toBeChecked();
    await expect(work).toBeVisible();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await work.click();

    // Scenario 3.
    const increase = page.getByRole('button', { name: 'Increase duration' });
    const decrease = page.getByRole('button', { name: 'Decrease duration' });
    const timer = page.locator('app-timer-display');
    await increase.click();
    await expect(timer).toHaveText('30:00');

    // Scenario 5: 50 minutes of work pays twice the default 100 ₴ rate, study twice 125 ₴.
    for (let minutes = 30; minutes < 50; minutes += 5) {
      await increase.click();
    }
    await expect(timer).toHaveText('50:00');
    await expect(start).toHaveText(/Start\s*\+200\s*₴/);
    await study.click();
    await expect(start).toHaveText(/Start\s*\+250\s*₴/);

    // Scenario 4.
    for (let minutes = 50; minutes < 120; minutes += 5) {
      await increase.click();
    }
    await expect(increase).toBeDisabled();
    await expect(decrease).toBeEnabled();
    for (let minutes = 120; minutes > 15; minutes -= 5) {
      await decrease.click();
    }
    await expect(decrease).toBeDisabled();
    await expect(increase).toBeEnabled();
    await expect(timer).toHaveText('15:00');

    // SC-005: nothing on the page takes typing.
    await expect(page.locator('main').getByRole('textbox')).toHaveCount(0);
    await expect(page.locator('main').getByRole('spinbutton')).toHaveCount(0);
    await expectControlsClear(page);

    // Scenarios 6 and 7: one line names the session, Stop takes Start's place, and a note says the alert
    // needs the app open.
    await start.click();
    const stop = page.getByRole('button', { name: 'Stop' });
    await expect(stop).toBeVisible();
    await expect(page.locator('app-session-config')).toHaveText('Study · 15 min');
    await expect(card.getByText('Leave the app open to get an alert at the end.')).toBeVisible();
    await expect(card.getByRole('radio')).toHaveCount(0);
    await expect(start).toHaveCount(0);
    await expectControlsClear(page);

    await stop.click();
    await page.locator('app-confirm-dialog').getByRole('button', { name: 'Stop session' }).click();
    await expect(start).toBeEnabled();
    await expect(timer).toHaveText('15:00');
  });
});
