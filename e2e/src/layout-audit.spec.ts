import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { FALLBACK_CATEGORY_ID } from '../../src/app/core/constants/initial-reward-categories.const';
import { CURRENT_USER_ID, CURRENT_USER_NAME } from '../../src/app/core/models/user.model';
import { JAR_STATEMENT_HEADER } from '../../src/app/features/jar-import/constants/jar-statement-format.const';
import { jarStatementOf } from '../../src/app/features/jar-import/testing/jar-statement.fixture';
import {
  CATEGORY_NAME_MAX_LENGTH,
  DIFFICULTY_NAME_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  TITLE_MAX_LENGTH,
} from '../../src/app/shared/constants/text-length.const';
import { openDialog } from './dialog';
import { backupFixture, malformedBackupFixture } from '../../src/app/features/backup/testing/backup.fixture';
import { encryptedBackupFixture } from '../../src/app/features/backup/testing/encrypted-backup.fixture';
import { BACKUP_ENCRYPTION_STORAGE_KEY } from '../../src/app/features/backup/constants/backup-encryption.const';
import { importFile } from './backup-import.fixture';
import { toDateKey } from '../../src/app/core/dates/date-key';
import { DRIVE_CONNECTION_STORAGE_KEY } from '../../src/app/features/backup/constants/google-drive.const';
import { installGoogleFake } from './google-drive.fake';
import type { GoogleFake } from './google-drive.fake';

// The layout audit: every screen, at every supported width, filled with the worst content the forms
// allow, must keep all of its text inside its box and must not scroll sideways.
// docs/design_system.md, "Responsive layout", is the rulebook this enforces.
//
// The audit measures; it cannot judge how a screen looks. To look, run it with
// LAYOUT_AUDIT_SCREENSHOTS=1 and open test-results/layout-audit/<width>/<screen>.png.
const SCREENSHOT_DIR = join(__dirname, '../../test-results/layout-audit');

// The floor, a typical phone, each breakpoint in _tokens.scss, and a wide desktop.
// 840 matters most: the side rail appears there and takes 240px, so the content is narrower than at 600.
const WIDTHS = [360, 390, 600, 840, 1024, 1280, 1920];
const RAIL_FROM = 840;

// The first of the month, when the "per day" average is the whole month's total: the most digits it
// will ever have.
const NOW = new Date('2026-01-01T12:00:00');

const OVERLAY = '.cdk-overlay-container';

declare global {
  interface Window {
    // Set once the "data import: replacing" screen holds the import's transaction open.
    importHeld?: boolean;
  }
}

interface Screen {
  name: string;
  path: string;
  // Rendered only once the screen's data has loaded, so the audit never measures an empty shell.
  ready: string;
  // Brings the screen into the state to measure. Runs after navigation.
  open?: (page: Page) => Promise<void>;
  close?: (page: Page) => Promise<void>;
  // What to measure; the whole page unless the screen is an overlay on top of one.
  root?: string;
  // Routed only in a dev build (ngDevMode in app.routes.ts), so not audited against the production one.
  devOnly?: boolean;
}

// Add a screen here whenever you add a route, a tab, a dialog or any other state with its own layout.
const SCREENS: Screen[] = [
  ...(
    ['idle', 'checking', 'review', 'replacing', 'error', 'safety-preparing', 'ready-share', 'confirmation'] as const
  ).map((state): Screen => ({
    name: `data import: ${state}`,
    path: 'settings/data-import',
    ready: 'app-data-import-page .choose-button',
    ...(state === 'confirmation' ? { root: OVERLAY } : {}),
    ...(state === 'replacing'
      ? {
          close: async (page: Page) => {
            await page.evaluate(() => {
              window.dispatchEvent(new Event('pagehide'));
            });
            await expect(page.getByRole('alert')).toContainText('Your data was preserved');
          },
        }
      : {}),
    open: async (page) => {
      if (state === 'idle') return;
      if (state === 'checking')
        await page.evaluate(() => {
          const read = File.prototype.text;
          File.prototype.text = function () {
            return new Promise<string>((resolve, reject) => {
              setTimeout(() => {
                void read.call(this).then(resolve, reject);
              }, 30_000);
            });
          };
        });
      const fixture = backupFixture();
      Object.assign(fixture.data['users'][0] as object, { balance: 9_999_999 });
      await page
        .locator('app-data-import-page input[type="file"]')
        .setInputFiles(importFile(state === 'error' ? malformedBackupFixture() : fixture, 'W'.repeat(180) + '.txt'));
      if (state === 'checking') {
        await expect(page.getByText('Checking backup…', { exact: true })).toBeVisible();
        return;
      }
      if (state === 'error') {
        await expect(page.getByRole('alert')).toBeVisible();
        return;
      }
      await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
      if (state === 'safety-preparing' || state === 'ready-share') {
        await page.evaluate((ready) => {
          Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
          Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: () =>
              ready ? Promise.reject(new DOMException('Fresh tap', 'NotAllowedError')) : new Promise<void>(() => {}),
          });
        }, state === 'ready-share');
        await page.getByRole('button', { name: 'Export current data', exact: true }).click();
        if (state === 'ready-share')
          await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
        else await expect(page.locator('app-backup-export-actions [aria-busy="true"]')).toBeVisible();
      }
      if (state === 'confirmation' || state === 'replacing') {
        if (state === 'replacing')
          await page.evaluate(() => {
            const originalClear = IDBObjectStore.prototype.clear;
            const originalCommit = IDBTransaction.prototype.commit;
            let held: IDBTransaction | undefined;
            IDBTransaction.prototype.commit = function () {
              if (this.mode !== 'readwrite') originalCommit.call(this);
            };
            IDBObjectStore.prototype.clear = function () {
              const request = originalClear.call(this);
              if (!held && this.transaction.mode === 'readwrite') {
                held = this.transaction;
                const store = this;
                const pump = () => {
                  try {
                    store.get('__layout_keepalive__').onsuccess = pump;
                  } catch {
                    /* Transaction was aborted by cleanup. */
                  }
                };
                pump();
                window.addEventListener(
                  'pagehide',
                  () => {
                    held?.abort();
                  },
                  { once: true },
                );
                window.importHeld = true;
              }
              return request;
            };
          });
        await openDialog(
          page.getByRole('button', { name: 'Replace data', exact: true }),
          page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }),
        );
        if (state === 'replacing') {
          await page.getByRole('dialog').getByRole('button', { name: 'Replace data', exact: true }).click();
          await expect(page.getByText('Replacing data…', { exact: true })).toBeVisible();
          // The message shows before the import has read the device's data and cleared the first table.
          // Until then there is no transaction for `close` to abort.
          await page.waitForFunction(() => window.importHeld);
        }
      }
    },
  })),
  { name: 'dashboard', path: 'dashboard', ready: 'app-stat-card' },
  {
    name: 'dashboard: quick actions',
    path: 'dashboard',
    ready: 'app-stat-card',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('button', { name: 'Quick actions' }).click();
      await expect(page.getByRole('menuitem', { name: 'New daily task' })).toBeVisible();
    },
  },
  {
    // Two years: one bar per month, with the chart's widest axis labels ("Jan '24").
    name: 'dashboard: earnings over a long range',
    path: 'dashboard',
    ready: 'app-stat-card',
    open: async (page) => {
      const filter = page.locator('app-period-filter');
      await filter.getByRole('radio', { name: 'Custom' }).click();
      await filter.getByPlaceholder('Start date').fill('1/1/2024');
      await filter.getByPlaceholder('End date').fill('1/1/2026');
      await filter.getByPlaceholder('End date').blur();
      await expect(page.getByRole('heading', { name: 'Monthly earnings' })).toBeVisible();
    },
  },
  {
    name: 'dashboard: quick spend dialog',
    path: 'dashboard',
    ready: 'app-stat-card',
    root: OVERLAY,
    open: async (page) => {
      await openDialog(
        page.getByRole('button', { name: 'Quick spend' }).first(),
        page.locator('app-quick-spend-dialog').getByLabel('Amount'),
      );
      await page.locator('app-quick-spend-dialog mat-select').click();
      await page.getByRole('option').filter({ hasText: 'WWWW' }).click();
    },
  },
  {
    name: 'dashboard: quick spend dialog, invalid amount',
    path: 'dashboard',
    ready: 'app-stat-card',
    root: OVERLAY,
    open: async (page) => {
      await openDialog(
        page.getByRole('button', { name: 'Quick spend' }).first(),
        page.locator('app-quick-spend-dialog').getByLabel('Amount'),
      );
      await page.locator('app-quick-spend-dialog').getByLabel('Amount').fill('12.5');
      await page.locator('app-quick-spend-dialog').getByLabel('Amount').blur();
      await expect(page.locator('app-quick-spend-dialog mat-error')).toBeVisible();
    },
  },
  { name: 'tasks', path: 'tasks', ready: 'app-daily-task-item' },
  {
    name: 'tasks: new daily task form',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.getByRole('button', { name: 'Add daily task' }).click();
      await page.getByPlaceholder('e.g. Morning Workout').fill('W'.repeat(TITLE_MAX_LENGTH));
      await page.getByRole('button', { name: 'Add difficulty' }).click();
    },
  },
  {
    name: 'tasks: daily task opened',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.locator('app-daily-task-item button.summary').first().click();
      await expect(page.locator('.pd-difficulty').first()).toBeVisible();
    },
  },
  {
    name: 'tasks: done today opened',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.getByRole('button', { name: /Done today/ }).click();
      await page.locator('#daily-tasks-done app-daily-task-item button.summary').first().click();
      await expect(page.locator('#daily-tasks-done').getByRole('button', { name: 'Edit daily task' })).toBeVisible();
    },
  },
  {
    name: 'tasks: reorder daily tasks',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.getByRole('button', { name: 'Reorder' }).click();
      await expect(page.locator('app-daily-task-reorder-list')).toBeVisible();
    },
  },
  {
    name: 'tasks: edit daily task form',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.locator('app-daily-task-item button.summary').first().click();
      await page.getByRole('button', { name: 'Edit daily task' }).first().click();
      await expect(page.locator('app-daily-task-form')).toBeVisible();
    },
  },
  {
    name: 'tasks: delete daily task confirmation',
    path: 'tasks',
    ready: 'app-daily-task-item',
    root: OVERLAY,
    open: async (page) => {
      await page.locator('app-daily-task-item button.summary').first().click();
      await page.getByRole('button', { name: 'Edit daily task' }).first().click();
      await page.getByRole('button', { name: 'Delete task' }).click();
      await expect(page.locator('app-confirm-dialog')).toBeVisible();
    },
  },
  {
    name: 'tasks: one-off tab',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.getByRole('tab', { name: /One-off/ }).click();
      await expect(page.locator('app-task-item').first()).toBeVisible();
    },
  },
  {
    name: 'tasks: new one-off task form',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.getByRole('tab', { name: /One-off/ }).click();
      await page.getByRole('button', { name: 'Add one-off task' }).click();
      await page.getByPlaceholder('e.g. Pay internet bill').fill('W'.repeat(TITLE_MAX_LENGTH));
    },
  },
  {
    name: 'tasks: edit one-off task form',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.getByRole('tab', { name: /One-off/ }).click();
      await page.getByRole('button', { name: 'Edit one-off task' }).first().click();
      await expect(page.locator('app-task-form')).toBeVisible();
    },
  },
  {
    name: 'tasks: completed one-off tasks opened',
    path: 'tasks',
    ready: 'app-daily-task-item',
    open: async (page) => {
      await page.getByRole('tab', { name: /One-off/ }).click();
      await page.getByRole('button', { name: /Completed \(/ }).click();
      await expect(page.locator('#oneoff-tasks-done app-task-item').first()).toBeVisible();
    },
  },
  {
    name: 'tasks: delete one-off task confirmation',
    path: 'tasks',
    ready: 'app-daily-task-item',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('tab', { name: /One-off/ }).click();
      await page.getByRole('button', { name: 'Delete one-off task' }).first().click();
      await expect(page.locator('app-confirm-dialog')).toBeVisible();
    },
  },
  { name: 'goals', path: 'goals', ready: 'app-goal-item' },
  {
    name: 'goals: edit dialog',
    path: 'goals',
    ready: 'app-goal-item',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('button', { name: 'Edit' }).first().click();
      await expect(page.locator('app-goal-form-dialog')).toBeVisible();
    },
  },
  {
    name: 'goals: goal complete dialog',
    path: 'goals',
    ready: 'app-goal-item',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('button', { name: 'Complete' }).first().click();
      await expect(page.locator('app-celebration-dialog')).toBeVisible();
    },
  },
  {
    name: 'goals: delete confirmation',
    path: 'goals',
    ready: 'app-goal-item',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('button', { name: 'Delete' }).first().click();
      await expect(page.locator('app-confirm-dialog')).toBeVisible();
    },
  },
  { name: 'rewards: store', path: 'rewards', ready: 'app-reward-card' },
  {
    name: 'rewards: affordable',
    path: 'rewards',
    ready: 'app-reward-card',
    open: async (page) => {
      await page.getByRole('switch', { name: 'Affordable now' }).click();
      await expect(page.getByRole('button', { name: 'Clear filters' })).toBeVisible();
    },
  },
  {
    name: 'rewards: no matches',
    path: 'rewards',
    ready: 'app-reward-card',
    open: async (page) => {
      await page.getByPlaceholder('Search rewards').fill('unmatched reward');
      await expect(page.getByText('No matching rewards')).toBeVisible();
    },
  },
  {
    name: 'rewards: category filter open',
    path: 'rewards',
    ready: 'app-reward-card',
    root: OVERLAY,
    open: async (page) => {
      await page.locator('app-reward-store .category-field mat-select').click();
      await expect(page.getByRole('option').first()).toBeVisible();
    },
  },
  {
    name: 'rewards: reward dialog and its snackbar',
    path: 'rewards',
    ready: 'app-reward-card',
    root: OVERLAY,
    open: async (page) => {
      await page.locator('app-reward-card').first().getByRole('button', { name: 'Reward options' }).click();
      await page.getByRole('menuitem', { name: 'Edit' }).click();
      await expect(page.locator('app-reward-form-dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.locator('simple-snack-bar')).toBeVisible();
    },
  },
  {
    name: 'rewards: delete confirmation',
    path: 'rewards',
    ready: 'app-reward-card',
    root: OVERLAY,
    open: async (page) => {
      await page.locator('app-reward-card').first().getByRole('button', { name: 'Reward options' }).click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      await expect(page.locator('app-confirm-dialog')).toBeVisible();
    },
  },
  {
    name: 'rewards: history',
    path: 'rewards',
    ready: 'app-reward-card',
    open: async (page) => {
      await page.getByRole('tab', { name: /History/ }).click();
      await expect(page.locator('.ledger-item').first()).toBeVisible();
    },
  },
  {
    name: 'rewards: revert confirmation',
    path: 'rewards',
    ready: 'app-reward-card',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('tab', { name: /History/ }).click();
      await page.getByRole('button', { name: 'Revert withdrawal and refund balance' }).first().click();
      await expect(page.locator('app-confirm-dialog')).toBeVisible();
    },
  },
  {
    name: 'rewards: analytics',
    path: 'rewards',
    ready: 'app-reward-card',
    open: async (page) => {
      await page.getByRole('tab', { name: /Analytics/ }).click();
      await page.locator('.legend-item').first().dispatchEvent('mouseenter');
      await expect(page.locator('.center-sub')).toBeVisible();
    },
  },
  { name: 'categories', path: 'rewards/categories', ready: '.category-row' },
  {
    name: 'categories: category dialog',
    path: 'rewards/categories',
    ready: '.category-row',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('button', { name: 'Edit category' }).last().click();
      await expect(page.locator('app-category-form-dialog')).toBeVisible();
    },
  },
  {
    name: 'categories: delete confirmation',
    path: 'rewards/categories',
    ready: '.category-row',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('button', { name: 'Delete category' }).last().click();
      await expect(page.locator('app-confirm-dialog')).toBeVisible();
    },
  },
  // The reward badge on Start appears once the seeded rates have loaded, and the history chart once the
  // seeded sessions have; Today counts them in the same read.
  {
    name: 'pomodoro',
    path: 'pomodoro',
    ready: 'app-timer-controls app-badge',
    open: async (page) => {
      await expect(page.locator('app-pomodoro-today')).toContainText(`${String(POMODOROS_TODAY)} pomodoros`);
      await expect(page.locator('app-pomodoro-history-chart')).toBeVisible();
    },
  },
  {
    name: 'pomodoro: custom range',
    path: 'pomodoro',
    ready: 'app-pomodoro-history-chart',
    open: async (page) => {
      await page.locator('app-pomodoro-history').getByRole('radio', { name: 'Custom' }).click();
      await expect(page.locator('app-pomodoro-history .custom-range')).toBeVisible();
    },
  },
  {
    // Two years: one bar per month, with the chart's widest axis labels ("Jan '24").
    name: 'pomodoro: long range',
    path: 'pomodoro',
    ready: 'app-pomodoro-history-chart',
    open: async (page) => {
      const filter = page.locator('app-pomodoro-history app-period-filter');
      await filter.getByRole('radio', { name: 'Custom' }).click();
      await filter.getByPlaceholder('Start date').fill('1/1/2024');
      await filter.getByPlaceholder('End date').fill('1/1/2026');
      await filter.getByPlaceholder('End date').blur();
      await expect(page.getByRole('region', { name: 'Monthly pomodoros chart' })).toBeVisible();
    },
  },
  {
    name: 'pomodoro: empty period',
    path: 'pomodoro',
    ready: 'app-pomodoro-history-chart',
    open: async (page) => {
      const filter = page.locator('app-pomodoro-history app-period-filter');
      await filter.getByRole('radio', { name: 'Custom' }).click();
      await filter.getByPlaceholder('Start date').fill('1/1/2024');
      await filter.getByPlaceholder('End date').fill('1/31/2024');
      await filter.getByPlaceholder('End date').blur();
      await expect(page.locator('app-pomodoro-history .empty')).toBeVisible();
    },
  },
  {
    // 120 minutes pays three times the rate: the widest reward Start shows.
    name: 'pomodoro: longest session',
    path: 'pomodoro',
    ready: 'app-timer-controls app-badge',
    open: chooseLongestSession,
  },
  {
    // The longest session, for the widest time in the ring. Last of the pomodoro screens: the session it
    // starts stays running.
    name: 'pomodoro: running',
    path: 'pomodoro',
    ready: 'app-timer-controls app-badge',
    open: async (page) => {
      await chooseLongestSession(page);
      await page.getByRole('button', { name: /^Start/ }).click();
      await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    },
  },
  { name: 'daily scores', path: 'daily-scores', ready: '.score-btn' },
  {
    name: 'daily scores: custom range',
    path: 'daily-scores',
    ready: '.score-btn',
    open: async (page) => {
      await page.locator('app-period-filter').getByRole('radio', { name: 'Custom' }).click();
      await expect(page.locator('app-period-filter .custom-range')).toBeVisible();
    },
  },
  {
    // Two years: one bar per month, with the chart's widest axis labels ("Jan '24").
    name: 'daily scores: long range',
    path: 'daily-scores',
    ready: '.score-btn',
    open: async (page) => {
      const filter = page.locator('app-period-filter');
      await filter.getByRole('radio', { name: 'Custom' }).click();
      await filter.getByPlaceholder('Start date').fill('1/1/2024');
      await filter.getByPlaceholder('End date').fill('1/1/2026');
      await filter.getByPlaceholder('End date').blur();
      await expect(page.getByRole('heading', { name: 'Monthly average scores' })).toBeVisible();
    },
  },
  {
    name: 'daily scores: score selected',
    path: 'daily-scores',
    ready: '.score-btn',
    open: async (page) => {
      await page.getByRole('button', { name: 'Score 10' }).click();
      await expect(page.locator('.feedback-banner')).toBeVisible();
    },
  },
  // Saves today's score, which replaces the score input: keep it after the screens that need the input.
  {
    name: 'daily scores: score saved',
    path: 'daily-scores',
    ready: '.score-btn',
    open: async (page) => {
      await page.getByRole('button', { name: 'Score 10' }).click();
      await page.getByRole('button', { name: 'Save score' }).click();
      await expect(page.locator('.readonly-container')).toBeVisible();
    },
  },
  { name: 'settings', path: 'settings', ready: 'app-settings app-list-row' },
  {
    name: 'settings: daily reminder can be turned on',
    path: 'settings',
    ready: 'app-settings app-list-row',
    open: async (page) => {
      await page.evaluate(() => {
        Object.defineProperty(Notification, 'permission', { configurable: true, value: 'default' });
      });
      // Settings reads the permission whenever it opens: leave it in-app and come back.
      await page.getByRole('link', { name: 'Restore a backup' }).click();
      await expect(page.locator('app-data-import-page')).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('switch', { name: 'Daily score reminder' })).toBeEnabled();
    },
  },
  {
    name: 'settings: preparing backup',
    path: 'settings',
    ready: 'app-settings app-list-row',
    open: async (page) => {
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
        Object.defineProperty(navigator, 'share', { configurable: true, value: () => new Promise<void>(() => {}) });
      });
      await page.getByRole('button', { name: 'Export data' }).click();
      await expect(page.locator('app-backup-card [aria-busy="true"]')).toBeVisible();
    },
  },
  {
    name: 'settings: backup ready to share',
    path: 'settings',
    ready: 'app-settings app-list-row',
    open: async (page) => {
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
        Object.defineProperty(navigator, 'share', {
          configurable: true,
          value: () => Promise.reject(new DOMException('Fresh tap required', 'NotAllowedError')),
        });
      });
      await page.getByRole('button', { name: 'Export data' }).click();
      await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
    },
  },
  ...(
    [
      ['kept', true],
      ['not kept', false],
      ['unknown', undefined],
    ] as const
  ).map(([state, persisted]): Screen => ({
    name: `settings: storage ${state}`,
    path: 'settings',
    ready: 'app-settings app-list-row',
    open: async (page) => {
      await page.evaluate((value) => {
        Object.defineProperty(navigator, 'storage', {
          configurable: true,
          value:
            value === undefined
              ? undefined
              : { persisted: () => Promise.resolve(value), persist: () => Promise.resolve(value) },
        });
      }, persisted);
      // The Backup card reads the state whenever it opens: leave Settings in-app and come back.
      await page.getByRole('link', { name: 'Restore a backup' }).click();
      await expect(page.locator('app-data-import-page')).toBeVisible();
      await page.goBack();
      await expect(page.locator('app-backup-card')).toBeVisible();
      const status = page.locator('app-backup-card [role="status"]');
      if (persisted === undefined) await expect(status).toHaveCount(0);
      else await expect(status).toContainText(persisted ? 'keeps this data' : 'may clear this data');
    },
  })),
  ...(
    [
      ['connected', undefined],
      ['popup blocked', "Your browser blocked Google's window."],
      ['error', 'Your Google Drive is full.'],
      ['backing up', 'Backing up to Google Drive…'],
    ] as const
  ).map(([state, shown]): Screen => ({
    name: `settings: google drive ${state}`,
    path: 'settings',
    ready: 'app-settings app-list-row',
    open: async (page) => {
      await connectDrive(page, 'app-drive-backup-actions', (fake) => {
        if (state === 'popup blocked') fake.nextTokens('popup_failed_to_open');
        if (state === 'error') fake.failNext('start-upload', { status: 403, reason: 'storageQuotaExceeded' });
        if (state === 'backing up') fake.hold('put');
      });
      if (state === 'connected') return;
      await page.getByRole('button', { name: 'Back up to Drive' }).click();
      await expect(page.locator('app-drive-backup-actions')).toContainText(shown);
    },
    close: disconnectDrive,
  })),
  {
    name: 'settings: google drive encrypted',
    path: 'settings',
    ready: 'app-settings app-list-row',
    open: async (page) => {
      await encryptBackups(page);
      await connectDrive(page, 'app-drive-backup-actions');
      await expect(page.locator('app-drive-backup-actions')).toContainText('locked with a passphrase');
    },
    close: async (page) => {
      await disconnectDrive(page);
      await plainBackups(page);
    },
  },
  {
    name: 'settings: encryption on',
    path: 'settings',
    ready: 'app-settings app-list-row',
    open: async (page) => {
      await encryptBackups(page);
      await page.reload();
      await expect(page.locator('app-backup-card .encryption-explanation')).toBeVisible();
    },
    close: plainBackups,
  },
  ...(['empty', 'errors'] as const).map((state): Screen => ({
    name: state === 'empty' ? 'settings: passphrase dialog' : 'settings: passphrase dialog errors',
    path: 'settings',
    ready: 'app-settings app-list-row',
    root: OVERLAY,
    open: async (page) => {
      await encryptBackups(page);
      await page.reload();
      const dialog = page.locator('app-backup-passphrase-dialog');
      await openDialog(
        page.getByRole('button', { name: 'Download', exact: true }),
        dialog.getByLabel('Passphrase', { exact: true }),
      );
      if (state === 'empty') return;
      // Longer than the limit: the field keeps the first 256 characters and says nothing is wrong with them.
      await dialog.getByLabel('Passphrase', { exact: true }).fill(word(300));
      await dialog.getByLabel('Type it again').fill('short');
      await dialog.getByRole('button', { name: 'Lock and continue' }).click();
      await expect(dialog.locator('mat-error')).toContainText("The passphrases don't match.");
    },
    close: plainBackups,
  })),
  {
    name: 'settings: invalid pomodoro rewards',
    path: 'settings',
    ready: 'app-settings app-list-row',
    root: OVERLAY,
    open: async (page) => {
      const dialog = page.locator('app-pomodoro-rewards-dialog');
      await openDialog(page.getByRole('button', { name: 'Pomodoro rewards' }), dialog.getByLabel('Work'));
      await dialog.getByLabel('Work').fill('12.5');
      await dialog.getByLabel('Study').fill('12.5');
      await dialog.getByLabel('Work').focus();
      await expect(dialog.locator('mat-error')).toHaveCount(2);
    },
  },
  {
    name: 'settings: balance setup dialog',
    path: 'settings',
    ready: 'app-settings app-list-row',
    root: OVERLAY,
    open: async (page) => {
      await openDialog(
        page.getByRole('button', { name: 'Set up balance' }),
        page.locator('app-balance-setup-dialog').getByLabel('Balance'),
      );
      await page.locator('app-balance-setup-dialog').getByLabel('Balance').fill('12.5');
      await page.locator('app-balance-setup-dialog').getByLabel('Balance').blur();
      await expect(page.locator('app-balance-setup-dialog mat-error')).toBeVisible();
    },
  },
  {
    name: 'settings: balance setup confirmation',
    path: 'settings',
    ready: 'app-settings app-list-row',
    root: OVERLAY,
    open: async (page) => {
      await openDialog(
        page.getByRole('button', { name: 'Set up balance' }),
        page.locator('app-balance-setup-dialog').getByLabel('Balance'),
      );
      await page.locator('app-balance-setup-dialog').getByLabel('Balance').fill('9999999');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.locator('app-confirm-dialog')).toBeVisible();
    },
  },
  {
    name: 'settings: delete all data confirmation',
    path: 'settings',
    ready: 'app-settings app-list-row',
    root: OVERLAY,
    open: async (page) => {
      await page.getByRole('button', { name: 'Delete all data' }).click();
      await expect(page.locator('app-confirm-dialog')).toBeVisible();
    },
  },
  ...(['locked', 'wrong passphrase'] as const).map((state): Screen => ({
    name: `data import: ${state}`,
    path: 'settings/data-import',
    ready: 'app-data-import-page .choose-button',
    open: async (page) => {
      await page
        .locator('app-data-import-page input[type="file"]')
        .setInputFiles(importFile(await encryptedBackupFixture('synthetic passphrase'), word(180) + '.txt'));
      const field = page.locator('app-backup-unlock-form').getByLabel('Passphrase', { exact: true });
      await expect(field).toBeVisible();
      if (state === 'locked') return;
      await field.fill(word(256));
      await page.locator('app-backup-unlock-form').getByRole('button', { name: 'Unlock' }).click();
      await expect(page.locator('app-backup-unlock-form').getByRole('alert')).toBeVisible();
    },
  })),
  ...(['listed', 'downloading'] as const).map((state): Screen => ({
    name: `data import: drive ${state === 'listed' ? 'backups listed' : 'backup downloading'}`,
    path: 'settings/data-import',
    ready: 'app-data-import-page .choose-button',
    open: async (page) => {
      await connectDrive(page, 'app-drive-backup-list', (fake) => {
        for (let index = 0; index < DRIVE_BACKUPS; index++)
          fake.seedBackup(`${word(116)}.txt`, '{}', {
            exportedAt: new Date(NOW.getTime() - index * 86_400_000).toISOString(),
          });
        if (state === 'downloading') fake.hold('download');
      });
      await page.getByRole('button', { name: 'Show Drive backups' }).click();
      await expect(page.locator('app-drive-backup-list button.row')).toHaveCount(DRIVE_BACKUPS);
      if (state === 'listed') return;
      await page.locator('app-drive-backup-list button.row').first().click();
      await expect(page.locator('app-drive-backup-list')).toContainText('Downloading…');
    },
    close: disconnectDrive,
  })),
  { name: 'jar import', path: 'settings/jar-import', ready: '.choose-button' },
  {
    name: 'jar import: rejected file',
    path: 'settings/jar-import',
    ready: '.choose-button',
    open: async (page) => {
      // The message quotes the value it could not read: text from the file, of any length.
      const row = `${url(1000)},Разові поповнення,1.00,UAH,"","Йога",1.00,UAH`;
      await pickJarStatement(page, `${word(300)}.csv`, [JAR_STATEMENT_HEADER, row].join('\n'));
      await expect(page.getByRole('alert')).toContainText('could not be read');
    },
  },
  {
    name: 'jar import: worst-case statement',
    path: 'settings/jar-import',
    ready: '.choose-button',
    open: async (page) => {
      await pickJarStatement(page, 'Jar_statement.csv', worstCaseJarStatement());
      await expect(page.locator('.review-row')).toHaveCount(JAR_ONE_OFFS + 5);
    },
  },
  { name: 'telegram import', path: 'settings/telegram-import', ready: '.choose-button' },
  {
    name: 'telegram import: rejected file',
    path: 'settings/telegram-import',
    ready: '.choose-button',
    open: async (page) => {
      const broken = JSON.stringify({
        messages: [{ id: 1, type: 'message', date: url(1000), text: '9/10' }],
      });
      await pickTelegramExport(page, `${word(300)}.json`, broken);
      await expect(page.getByRole('alert')).toContainText('Invalid message date');
    },
  },
  {
    name: 'telegram import: worst-case export',
    path: 'settings/telegram-import',
    ready: '.choose-button',
    open: async (page) => {
      const messages = [
        { id: 1, type: 'message', date: '2025-12-30T22:00:00', text: '9/10' },
        { id: 2, type: 'message', date: '2025-12-30T23:00:00', text: '10/10' },
        { id: 3, type: 'message', date: '2025-12-31T22:00:00', text: '9/10' },
        { id: 4, type: 'message', date: '2026-01-01T10:00:00', text: word(500) },
        { id: 5, type: 'message', date: '2026-01-01T11:00:00', text: url(500) },
        { id: 6, type: 'message', date: '2026-01-01T12:00:00', text: prose(500) },
      ];
      await pickTelegramExport(page, `${word(300)}.json`, JSON.stringify({ messages }));
      await expect(page.locator('.import-button')).toBeVisible();
    },
  },
  { name: 'design system gallery', path: 'design-system', ready: 'app-stat-card', devOnly: true },
];

// The lists again with nothing in them: an empty state is a layout of its own. Audited before the
// worst case is seeded.
const EMPTY_SCREENS: Screen[] = [
  {
    name: 'data import: no drive backups',
    path: 'settings/data-import',
    ready: 'app-data-import-page .choose-button',
    open: async (page) => {
      await connectDrive(page, 'app-drive-backup-list');
      await page.getByRole('button', { name: 'Show Drive backups' }).click();
      await expect(page.locator('app-drive-backup-list app-empty-state')).toBeVisible();
    },
    close: disconnectDrive,
  },
  { name: 'dashboard: no earnings', path: 'dashboard', ready: '.empty-earnings-indicator' },
  { name: 'tasks: nothing yet', path: 'tasks', ready: 'app-empty-state' },
  {
    name: 'tasks: no one-off tasks yet',
    path: 'tasks',
    ready: 'app-empty-state',
    open: async (page) => {
      await page.getByRole('tab', { name: /One-off/ }).click();
      await expect(page.locator('app-task-list app-empty-state')).toBeVisible();
    },
  },
  { name: 'goals: nothing yet', path: 'goals', ready: 'app-empty-state' },
  { name: 'pomodoro: nothing yet', path: 'pomodoro', ready: 'app-pomodoro-history .empty' },
  { name: 'rewards: empty store', path: 'rewards', ready: 'app-reward-store app-empty-state' },
  {
    name: 'rewards: no milestones',
    path: 'rewards',
    ready: 'app-reward-store app-empty-state',
    open: async (page) => {
      await page.getByRole('radio', { name: /Claimed/ }).click();
      await expect(page.getByText('No claimed milestones')).toBeVisible();
    },
  },
  {
    name: 'rewards: empty history',
    path: 'rewards',
    ready: 'app-reward-store app-empty-state',
    open: async (page) => {
      await page.getByRole('tab', { name: /History/ }).click();
      await expect(page.locator('app-withdrawal-ledger app-empty-state')).toBeVisible();
    },
  },
  {
    name: 'rewards: empty analytics',
    path: 'rewards',
    ready: 'app-reward-store app-empty-state',
    open: async (page) => {
      await page.getByRole('tab', { name: /Analytics/ }).click();
      await expect(page.locator('app-spending-analytics app-empty-state')).toBeVisible();
    },
  },
];

// Screens that are known not to fit at a width, each with the reason. This list may only shrink:
// an entry whose screen fits again fails the audit until the entry is deleted. Never add an entry to
// make new work pass; fix the layout instead.
const KNOWN_GAPS: { screen: string; width: number; reason: string }[] = [];

const ROUTE_FILES_ROOT = join(__dirname, '../../src/app');

const DATABASE = 'pocket-discipline-db';
// The tables behind the lists. A new database comes with starter goals, so "empty" has to be made.
const LIST_STORES = ['goals', 'dailyTasks', 'tasks', 'rewards', 'withdrawals'];

type Rows = Record<string, object[]>;

// Empties the lists and writes the given rows in their place, in one transaction. The app must have
// opened its database already, and reads the result on its next load.
async function replaceLists(page: Page, rows: Rows = {}): Promise<void> {
  await page.evaluate(
    async ({ database, lists, rows: written }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(database);
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error('could not open the database'));
        };
      });

      const tx = db.transaction([...new Set([...lists, ...Object.keys(written)])], 'readwrite');
      for (const store of lists) tx.objectStore(store).clear();
      for (const [store, storeRows] of Object.entries(written)) {
        for (const row of storeRows) tx.objectStore(store).put(row);
      }

      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => {
          resolve();
        };
        tx.onerror = () => {
          reject(new Error('could not write the database'));
        };
      });
      db.close();
    },
    { database: DATABASE, lists: LIST_STORES, rows },
  );
}

// One unbroken word of the widest glyph, a URL, and ordinary long words: the three shapes a
// limit-length value takes.
const word = (length: number) => 'W'.repeat(length);
const url = (length: number) => ('https://example.com/a/very/long/path/' + 'segment-'.repeat(200)).slice(0, length);
const prose = (length: number) =>
  'Supercalifragilistic expialidocious antidisestablishmentarianism '.repeat(20).slice(0, length);

// The most pomodoros a day: twenty of the longest session, every day for the last 30 days. Today's
// rewards add up to seven digits, and so do the 30 days'.
const POMODOROS_TODAY = 20;
const POMODORO_DAYS = 30;

function worstCaseRows(): Rows {
  // The page's clock is fixed at NOW, so these are the app's "now" and "today" too.
  const now = NOW.getTime();
  const today = toDateKey(NOW);

  const pomodoroSessions = Array.from({ length: POMODORO_DAYS * POMODOROS_TODAY }, (_, i) => {
    const daysAgo = Math.floor(i / POMODOROS_TODAY);
    const endTime = now - daysAgo * 86_400_000 - (i % POMODOROS_TODAY) * 60_000;
    return {
      id: `pomodoro-${String(i)}`,
      durationMinutes: 120,
      engagementType: i % 2 === 0 ? 'work' : 'study',
      startTime: endTime - 120 * 60_000,
      endTime,
      status: 'completed',
      rewardEarned: daysAgo === 0 ? 249_999 : 8_620,
    };
  });

  const goal = (id: string, text: string, extra: object = {}) => ({
    id,
    title: text,
    rewardValue: 1_234_567,
    status: 'ACTIVE',
    completedAt: null,
    createdAt: now,
    ...extra,
  });

  const difficulties = (name: (length: number) => string) =>
    [1, 2, 3, 4].map((step) => ({
      id: `d${String(step)}`,
      name: name(DIFFICULTY_NAME_MAX_LENGTH),
      baseReward: 1_000_000 * step,
    }));
  const dailyTask = (id: string, text: string, names: (length: number) => string, extra: object = {}) => ({
    id,
    title: text,
    createdAt: now,
    difficulties: difficulties(names),
    streak: 0,
    lastCompletedAt: null,
    ...extra,
  });

  const task = (id: string, text: string, isCompleted: boolean) => ({
    id,
    title: text,
    type: 'ONEOFF',
    rewardValue: 9_999_999,
    isCompleted,
    lastCompletedAt: isCompleted ? now : null,
    createdAt: now,
  });

  const category = (id: string, name: string, color: string) => ({
    id,
    name,
    color,
    icon: 'flight',
    isDefault: false,
    isProtected: false,
    createdAt: now,
  });

  const reward = (id: string, text: string, categoryId: string, extra: object = {}) => ({
    id,
    title: text,
    cost: 1000,
    categoryId,
    type: 'repeatable',
    status: 'active',
    claimCount: 0,
    claimedAt: null,
    createdAt: now,
    updatedAt: now,
    ...extra,
  });

  const withdrawal = (id: string, text: string, categoryId: string, notes: string | undefined, amount: number) => ({
    id,
    amount,
    title: text,
    categoryId,
    notes,
    date: today,
    timestamp: now,
    rewardId: id === 'spend-claim' ? 'reward-word' : null,
  });

  return {
    users: [
      {
        id: CURRENT_USER_ID,
        name: CURRENT_USER_NAME,
        balance: 1_234_567,
        createdAt: now,
        updatedAt: now,
        lastExportedAt: new Date(1990, 0, 1).getTime(),
      },
    ],
    pomodoroSessions,
    pomodoroRewardRates: [
      { engagementType: 'work', baseReward: 10_000_000 },
      { engagementType: 'study', baseReward: 10_000_000 },
    ],
    goals: [
      goal('goal-word', word(TITLE_MAX_LENGTH)),
      goal('goal-url', url(TITLE_MAX_LENGTH)),
      goal('goal-prose', prose(TITLE_MAX_LENGTH)),
      // Completed today, so it is also the month's earnings on the dashboard.
      goal('goal-done', word(TITLE_MAX_LENGTH), { rewardValue: 9_999_999, status: 'COMPLETED', completedAt: now }),
    ],
    dailyTasks: [
      dailyTask('daily-word', word(TITLE_MAX_LENGTH), word, {
        sortOrder: 0,
        streak: 365,
        lastCompletedAt: now - 86_400_000,
      }),
      dailyTask('daily-url', url(TITLE_MAX_LENGTH), prose, { sortOrder: 1 }),
      dailyTask('daily-done', word(TITLE_MAX_LENGTH), word, { sortOrder: 2, streak: 365, lastCompletedAt: now }),
    ],
    tasks: [
      task('task-word', word(TITLE_MAX_LENGTH), false),
      task('task-url', url(TITLE_MAX_LENGTH), false),
      task('task-prose', prose(TITLE_MAX_LENGTH), false),
      task('task-done', word(TITLE_MAX_LENGTH), true),
    ],
    rewardCategories: [
      category('cat-word', word(CATEGORY_NAME_MAX_LENGTH), '#e91e63'),
      category('cat-url', url(CATEGORY_NAME_MAX_LENGTH), '#009688'),
    ],
    rewards: [
      reward('reward-word', word(TITLE_MAX_LENGTH), 'cat-word'),
      reward('reward-url', url(TITLE_MAX_LENGTH), 'cat-url', { claimCount: 999 }),
      reward('reward-prose', prose(TITLE_MAX_LENGTH), FALLBACK_CATEGORY_ID, { cost: 9_999_999 }),
      reward('reward-claimed', word(TITLE_MAX_LENGTH), 'cat-word', {
        type: 'one-time',
        status: 'claimed',
        claimedAt: now,
      }),
    ],
    withdrawals: [
      withdrawal('spend-word', word(TITLE_MAX_LENGTH), 'cat-word', word(NOTES_MAX_LENGTH), 1235),
      withdrawal('spend-claim', `Claimed: ${word(TITLE_MAX_LENGTH)}`, 'cat-word', undefined, 2_000_000),
      withdrawal('spend-url', url(TITLE_MAX_LENGTH), 'cat-url', url(NOTES_MAX_LENGTH), 1235),
      withdrawal('spend-prose', prose(TITLE_MAX_LENGTH), FALLBACK_CATEGORY_ID, prose(NOTES_MAX_LENGTH), 1235),
    ],
  };
}

// More one-offs than a real statement has, each a review row of its own. The review adds five more:
// the habit, scores, pomodoro, top-ups and withdrawals.
const JAR_ONE_OFFS = 60;

// A jar statement with the longest labels the review can show: a habit whose label is the longest
// task title (it matches the seeded task, so the review says it adds to it), one-offs as one
// unbroken word, a URL and prose, and amounts that add up to seven digits.
function worstCaseJarStatement(): string {
  const letters = 'абвгдежзик';
  const oneOff = (i: number) => `Награда ${[...String(i)].map((digit) => letters[Number(digit)]).join('')}`;
  const at = (i: number) =>
    `${String((i % 28) + 1).padStart(2, '0')}.09.2025 ${String(8 + Math.floor(i / 28)).padStart(2, '0')}:00`;
  return jarStatementOf([
    [at(0), '1000000.00', `${word(TITLE_MAX_LENGTH)} (+10%)`],
    [at(1), '1000000.00', word(TITLE_MAX_LENGTH)],
    [at(2), '1000000.00', url(TITLE_MAX_LENGTH)],
    [at(3), '1000000.00', prose(TITLE_MAX_LENGTH)],
    [at(4), '1000000.00', '10/10'],
    [at(5), '1000000.00', 'Помидор работа 99'],
    [at(6), '1000000.00', 'Поповнення рахунку банки'],
    [at(7), '2999999.00', null],
    ...Array.from({ length: JAR_ONE_OFFS - 2 }, (_, i) => [at(8 + i), '1.00', oneOff(i)] as [string, string, string]),
  ]);
}

async function pickJarStatement(page: Page, name: string, text: string): Promise<void> {
  await page.locator('app-jar-import-page input[type="file"]').setInputFiles({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(text, 'utf8'),
  });
}

// The longest address Google allows in practice, as one unbroken word, and a month of daily backups
// whose file names were renamed to one long word.
const DRIVE_EMAIL = `${word(52)}@example.com`;
const DRIVE_BACKUPS = 30;
let driveFake: GoogleFake | undefined;

// Connects the page to the fake Google Drive for one screen. The audit shares one page across screens,
// so disconnectDrive() takes it all away again in the screen's close.
async function connectDrive(page: Page, ready: string, prepare?: (fake: GoogleFake) => void): Promise<void> {
  driveFake = await installGoogleFake(page, { email: DRIVE_EMAIL });
  prepare?.(driveFake);
  await page.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [DRIVE_CONNECTION_STORAGE_KEY, JSON.stringify({ email: DRIVE_EMAIL, displayName: 'Synthetic', connectedAt: 1 })],
  );
  await page.reload();
  await expect(page.locator(ready)).toContainText(DRIVE_EMAIL);
}

async function disconnectDrive(page: Page): Promise<void> {
  await page.evaluate((key) => {
    localStorage.removeItem(key);
  }, DRIVE_CONNECTION_STORAGE_KEY);
  await driveFake?.uninstall(page);
  driveFake = undefined;
}

// Turns on Encrypt backups for one screen; plainBackups() turns it off again in the screen's close,
// because the audit shares one page across screens.
async function encryptBackups(page: Page): Promise<void> {
  await page.evaluate((key) => {
    localStorage.setItem(key, 'on');
  }, BACKUP_ENCRYPTION_STORAGE_KEY);
}

async function plainBackups(page: Page): Promise<void> {
  await page.evaluate((key) => {
    localStorage.removeItem(key);
  }, BACKUP_ENCRYPTION_STORAGE_KEY);
}

async function chooseLongestSession(page: Page): Promise<void> {
  const increase = page.getByRole('button', { name: 'Increase duration' });
  for (let minutes = 25; minutes < 120; minutes += 5) {
    await increase.click();
  }
  await expect(increase).toBeDisabled();
}

async function pickTelegramExport(page: Page, name: string, text: string): Promise<void> {
  await page.locator('app-telegram-import-page input[type="file"]').setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(text, 'utf8'),
  });
}

// Runs in the page. Returns one line per piece of text that does not fit, and per region that scrolls sideways.
function findOverflow(rootSelector: string): string[] {
  const TOLERANCE = 1.5;
  const viewportWidth = document.documentElement.clientWidth;
  const root = document.querySelector(rootSelector) ?? document.body;
  const findings = new Set<string>();

  const label = (element: Element): string => {
    const classes = typeof element.className === 'string' ? element.className.trim().split(/\s+/).slice(0, 2) : [];
    return [element.tagName.toLowerCase(), ...classes.filter(Boolean)].join('.');
  };
  const trail = (element: Element): string => {
    const parts: string[] = [];
    for (let e: Element | null = element; e && e !== document.body && parts.length < 3; e = e.parentElement) {
      parts.unshift(label(e));
    }
    return parts.join(' > ');
  };
  const isHidden = (element: Element): boolean => {
    for (let e: Element | null = element; e; e = e.parentElement) {
      const style = getComputedStyle(e);
      if (style.display === 'none' || style.visibility === 'hidden') return true;
      if (e.classList.contains('cdk-visually-hidden')) return true;
      // Material draws a floating label 4px into its notch, and keeps inactive tabs in the DOM.
      if (e.classList.contains('mdc-notched-outline')) return true;
      if (e.tagName === 'MAT-TAB-BODY' && !e.classList.contains('mat-mdc-tab-body-active')) return true;
    }
    return false;
  };

  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? '';
    const parent = node.parentElement;
    if (!text || !parent || parent.closest('script, style, mat-icon, input, textarea') || isHidden(parent)) continue;

    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0) continue;
    const quoted = `"${text.slice(0, 20)}"`;

    if (rect.right > viewportWidth + TOLERANCE || rect.left < -TOLERANCE) {
      // Text cut with an ellipsis is laid out wider than its box on purpose.
      let truncated = false;
      for (let e: Element | null = parent; e && e !== document.body; e = e.parentElement) {
        if (getComputedStyle(e).textOverflow === 'ellipsis') truncated = true;
      }
      if (!truncated) findings.add(`${quoted} runs off the screen: ${trail(parent)}`);
      continue;
    }

    let truncated = false;
    for (let e: Element | null = parent; e && e !== document.body; e = e.parentElement) {
      const style = getComputedStyle(e);
      if (style.textOverflow === 'ellipsis') truncated = true;
      if (style.display === 'inline') continue;
      const box = e.getBoundingClientRect();
      if (box.width === 0) continue;
      const spill = Math.max(rect.right - box.right, box.left - rect.left);
      if (spill <= TOLERANCE) continue;
      if (style.overflowX === 'visible') {
        findings.add(`${quoted} sticks ${String(Math.round(spill))}px out of ${label(e)}: ${trail(parent)}`);
      } else if (!truncated) {
        findings.add(`${quoted} is cut off by ${label(e)} with no ellipsis: ${trail(parent)}`);
      }
      break;
    }
  }

  for (const text of root.querySelectorAll('svg text')) {
    const svg = text.closest('svg');
    if (!svg || isHidden(text)) continue;
    const box = svg.getBoundingClientRect();
    const rect = text.getBoundingClientRect();
    if (rect.left < box.left - TOLERANCE || rect.right > box.right + TOLERANCE) {
      findings.add(`"${(text.textContent ?? '').trim().slice(0, 20)}" is drawn outside its chart: ${trail(text)}`);
    }
  }

  // A fixed shell control can intercept a tap even when all the text fits. Ignore intentional
  // overlays (dialogs, menus and toasts) and controls outside the visible part of the page.
  const scroller = document.querySelector('.scroller')?.getBoundingClientRect();
  if (scroller) {
    for (const control of root.querySelectorAll('main button:enabled, main a[href]')) {
      if (isHidden(control)) continue;
      const rect = control.getBoundingClientRect();
      const y = rect.top + rect.height / 2;
      if (!rect.width || y < scroller.top || y >= scroller.bottom) continue;
      const hit = document.elementFromPoint(rect.left + rect.width / 2, y);
      if (hit?.closest('app-layout') && !hit.closest('main')) {
        findings.add(`${trail(hit)} covers ${trail(control)}`);
      }
    }
  }

  for (const element of document.querySelectorAll('*')) {
    // Nearly every element stops here, before any style is read.
    if (element.scrollWidth <= element.clientWidth + 1) continue;
    const overflowX = getComputedStyle(element).overflowX;
    const scrolls = element === document.documentElement || overflowX === 'auto' || overflowX === 'scroll';
    if (scrolls && !isHidden(element)) {
      findings.add(
        `${label(element)} scrolls sideways by ${String(element.scrollWidth - element.clientWidth)}px: ${trail(element)}`,
      );
    }
  }

  return [...findings];
}

// Resolves once the page has stopped changing: no DOM mutation for a moment, finite animations done,
// fonts loaded. Measuring earlier reads a layout that the data has not filled yet. A page that never
// stops changing fails here, by name, rather than at the test's timeout.
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const QUIET_MS = 300;
    const LIMIT_MS = 10_000;
    await new Promise<void>((resolve, reject) => {
      let timer = setTimeout(done, QUIET_MS);
      const observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(done, QUIET_MS);
      });
      const limit = setTimeout(() => {
        clearTimeout(timer);
        observer.disconnect();
        reject(new Error(`the page was still changing after ${String(LIMIT_MS)}ms`));
      }, LIMIT_MS);
      function done(): void {
        clearTimeout(limit);
        observer.disconnect();
        resolve();
      }
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.allSettled(finite.map((animation) => animation.finished));
    await document.fonts.ready;
  });
}

async function audit(page: Page, screen: Screen, width: number, testInfo: TestInfo): Promise<void> {
  await page.goto(screen.path);
  await expect(page.locator(screen.ready).first()).toBeVisible();
  await screen.open?.(page);
  await settle(page);

  if (process.env['LAYOUT_AUDIT_SCREENSHOTS']) {
    const file = `${screen.name.replace(/[^a-z0-9]+/gi, '-')}.png`;
    await page.screenshot({ path: join(SCREENSHOT_DIR, String(width), file), fullPage: true });
    if (
      (screen.path === 'settings/data-import' || screen.name.includes('google drive')) &&
      [360, 1280].includes(width)
    ) {
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((value) => {
          document.documentElement.dataset['theme'] = value;
        }, theme);
        await page.screenshot({
          path: join(SCREENSHOT_DIR, String(width), file.replace('.png', `-${theme}.png`)),
          fullPage: true,
        });
      }
      await page.evaluate(() => {
        delete document.documentElement.dataset['theme'];
      });
    }
  }

  const findings = await page.evaluate(findOverflow, screen.root ?? 'body');
  await screen.close?.(page);
  const gap = KNOWN_GAPS.find((known) => known.screen === screen.name && known.width === width);

  if (gap) {
    expect
      .soft(findings, `"${screen.name}" fits at ${String(width)}px again: delete its KNOWN_GAPS entry`)
      .not.toEqual([]);
    return;
  }
  if (findings.length > 0) {
    await testInfo.attach(`${screen.name} at ${String(width)}px`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  }
  expect.soft(findings, `"${screen.name}" does not fit at ${String(width)}px`).toEqual([]);
}

test.describe('Layout audit', { tag: '@smoke' }, () => {
  for (const width of WIDTHS) {
    test.describe(`at ${String(width)}px`, () => {
      const touch = width < RAIL_FROM;
      test.use({
        // The page scrolls inside the shell, so a screenshot shows only the viewport: make it tall.
        viewport: { width, height: process.env['LAYOUT_AUDIT_SCREENSHOTS'] ? 2400 : 900 },
        isMobile: touch,
        hasTouch: touch,
        contextOptions: { reducedMotion: 'reduce' },
      });

      test(`every screen fits at ${String(width)}px, empty and with worst-case content`, async ({ page }, testInfo) => {
        test.setTimeout(180_000);
        await page.clock.setFixedTime(NOW);
        // The app creates its database on its first load.
        await page.goto('dashboard');
        await expect(page.locator('app-balance-widget')).toBeVisible();

        await replaceLists(page);
        for (const screen of EMPTY_SCREENS) {
          await test.step(screen.name, () => audit(page, screen, width, testInfo));
        }

        await replaceLists(page, worstCaseRows());
        // e2e/playwright.smoke.config.ts runs against the production build and says so in its metadata.
        const production = testInfo.config.metadata['production'] === true;
        for (const screen of SCREENS.filter((candidate) => !(production && candidate.devOnly))) {
          await test.step(screen.name, () => audit(page, screen, width, testInfo));
        }
      });
    });
  }

  test('every route is audited', () => {
    const routeFiles = readdirSync(ROUTE_FILES_ROOT, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.routes.ts'),
    );
    // A redirect shows no screen of its own, so there is nothing to audit.
    const segments = routeFiles.flatMap((file) =>
      [...readFileSync(join(ROUTE_FILES_ROOT, file), 'utf8').matchAll(/path:\s*'([^']+)'(?!,\s*redirectTo)/g)].map(
        (match) => match[1],
      ),
    );
    const audited = new Set(SCREENS.flatMap((screen) => screen.path.split('/')));

    expect(segments.length).toBeGreaterThan(0);
    expect(
      segments.filter((segment) => !audited.has(segment)),
      'routes with no entry in SCREENS',
    ).toEqual([]);
  });
});
