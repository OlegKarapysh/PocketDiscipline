import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { BackupEnvelope } from '../../src/app/features/backup/models/backup-envelope.model';
import { backupFixture } from '../../src/app/features/backup/testing/backup.fixture';
import { encryptedBackupFixture } from '../../src/app/features/backup/testing/encrypted-backup.fixture';
import { DRIVE_CONNECTION_STORAGE_KEY } from '../../src/app/features/backup/constants/google-drive.const';
import { BACKUP_STORES, canonicalStores } from './backup-import.fixture';
import { installGoogleFake, seedDriveConnection } from './google-drive.fake';
import type { GoogleFake } from './google-drive.fake';
import { putRows, readStores } from './indexed-db';
import type { Rows } from './indexed-db';

const EMAIL = 'synthetic.tester@example.com';
const ROUTES = [
  'dashboard',
  'tasks',
  'goals',
  'pomodoro',
  'daily-scores',
  'rewards',
  'rewards/categories',
  'settings',
  'settings/data-import',
  'settings/jar-import',
  'settings/telegram-import',
];

const toast = (page: Page) => page.locator('simple-snack-bar');
const closeToast = async (page: Page) => {
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(toast(page)).toHaveCount(0);
};
const driveActions = (page: Page) => page.locator('app-drive-backup-actions');
const storedConnection = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), DRIVE_CONNECTION_STORAGE_KEY);

async function openSettings(page: Page): Promise<void> {
  await page.goto('settings');
  await expect(page.getByText(/Last backup:/)).toBeVisible();
}

async function backUp(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Back up to Drive' }).click();
}

async function localDownload(page: Page): Promise<string> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  return readFile(await (await downloading).path(), 'utf8');
}

test.describe('Google Drive backup', () => {
  test.describe('without a connection', () => {
    test('never contacts Google on any screen', async ({ page }) => {
      const fake = await installGoogleFake(page);
      for (const route of ROUTES) {
        await page.goto(route);
        await expect(page.locator('app-page-header').first()).toBeVisible();
      }
      await openSettings(page);
      await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(fake.requests).toEqual([]);
    });
  });

  test.describe('connecting', () => {
    let fake: GoogleFake;
    test.beforeEach(async ({ page }) => {
      fake = await installGoogleFake(page, { email: EMAIL });
      await openSettings(page);
    });

    test('stays connected across a reload without asking Google again until a Drive tap', async ({ page }) => {
      await expect(driveActions(page)).toContainText('The files there are not encrypted.');
      await page.getByRole('button', { name: 'Connect Google Drive' }).click();
      await expect(toast(page)).toContainText('Google Drive connected.');
      await expect(driveActions(page)).toContainText(`Connected as ${EMAIL}`);
      expect(fake.tokenRequests).toEqual([expect.objectContaining({ prompt: 'select_account' })]);
      await page.reload();
      await expect(driveActions(page)).toContainText(`Connected as ${EMAIL}`);
      await page.waitForLoadState('networkidle');
      expect(fake.tokenRequests).toHaveLength(1);
      await backUp(page);
      await expect(toast(page)).toContainText('Backed up to Google Drive.');
      expect(fake.tokenRequests[1]).toEqual({ prompt: '', login_hint: EMAIL });
    });

    test('says nothing when the user closes Google’s window', async ({ page }) => {
      fake.nextTokens('popup_closed');
      await page.getByRole('button', { name: 'Connect Google Drive' }).click();
      await expect.poll(() => fake.tokenRequests.length).toBe(1);
      await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeEnabled();
      await expect(driveActions(page).getByRole('alert')).toHaveCount(0);
      await expect(toast(page)).toHaveCount(0);
      expect(await storedConnection(page)).toBeNull();
    });

    test('asks for another tap when the browser blocks Google’s window', async ({ page }) => {
      fake.nextTokens('popup_failed_to_open');
      await page.getByRole('button', { name: 'Connect Google Drive' }).click();
      await expect(driveActions(page)).toContainText("Your browser blocked Google's window.");
      await page.getByRole('button', { name: 'Continue with Google' }).click();
      await expect(driveActions(page)).toContainText(`Connected as ${EMAIL}`);
    });

    test('explains a declined permission and stores nothing', async ({ page }) => {
      fake.nextTokens('unticked');
      await page.getByRole('button', { name: 'Connect Google Drive' }).click();
      await expect(driveActions(page).getByRole('alert')).toHaveText(
        'PocketDiscipline needs permission to keep its backups in your Drive. Connect again and allow it.',
      );
      expect(await storedConnection(page)).toBeNull();
    });
  });

  test.describe('backing up', () => {
    let fake: GoogleFake;
    test.beforeEach(async ({ page }) => {
      fake = await installGoogleFake(page, { email: EMAIL });
      await seedDriveConnection(page, EMAIL);
    });

    test(
      'stores the same file Download would, in the tagged folder, and records today',
      { tag: '@smoke' },
      async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-16T19:30:00'));
        await openSettings(page);
        await putRows(page, backupFixture().data as Rows);
        await page.reload();
        await expect(page.getByText('Last backup: Never')).toBeVisible();
        const { users } = await readStores(page, ['users']);

        await backUp(page);
        await expect(toast(page)).toContainText('Backed up to Google Drive.');
        await expect(page.getByText('Last backup: today')).toBeVisible();

        const [stored] = fake.backups();
        expect(fake.backups()).toHaveLength(1);
        expect(stored.name).toBe('pocket-discipline-2026-12-16-1930.txt');
        expect(stored.parents).toEqual([fake.folders()[0].id]);
        expect(fake.folders()[0].name).toBe('PocketDiscipline Backups');
        const envelope = JSON.parse(stored.content) as BackupEnvelope;
        expect(stored.appProperties).toEqual({ pdBackup: '1', exportedAt: envelope.exportedAt });
        expect(stored.content).not.toContain(EMAIL);
        expect(stored.content).not.toContain(fake.currentToken);

        // The same data and the same instant: undo the recorded backup time, then export locally.
        await putRows(page, { users });
        await page.reload();
        await expect(page.getByText('Last backup: Never')).toBeVisible();
        expect(await localDownload(page)).toBe(stored.content);
      },
    );

    test('adds a new file for every backup and leaves the earlier ones alone', async ({ page }) => {
      await openSettings(page);
      await backUp(page);
      await expect(toast(page)).toContainText('Backed up to Google Drive.');
      const [first] = fake.backups();
      const firstContent = first.content;
      await closeToast(page);
      await backUp(page);
      await expect.poll(() => fake.backups().length).toBe(2);
      expect(fake.backups()[0]).toMatchObject({ id: first.id, content: firstContent });
      expect(fake.folders()).toHaveLength(1);
    });

    test('creates the folder again after the user trashed it', async ({ page }) => {
      await openSettings(page);
      await backUp(page);
      await expect.poll(() => fake.backups().length).toBe(1);
      const trashed = fake.folders()[0].id;
      fake.trashFolder();
      await closeToast(page);
      await backUp(page);
      await expect.poll(() => fake.backups().length).toBe(1);
      expect(fake.folders()).toHaveLength(1);
      expect(fake.folders()[0].id).not.toBe(trashed);
      expect(fake.backups()[0].parents).toEqual([fake.folders()[0].id]);
    });

    for (const [name, step, failure, message] of [
      [
        'a dropped connection',
        'put',
        'abort',
        "Couldn't reach Google Drive. Check your connection, or use Download instead.",
      ],
      [
        'a full Drive',
        'start-upload',
        { status: 403, reason: 'storageQuotaExceeded' },
        'Your Google Drive is full. Free up space, or use Download instead.',
      ],
      [
        'a refused token',
        'put',
        { status: 401 },
        'Google needs you to confirm access again. Try again and allow access.',
      ],
    ] as const) {
      test(`reports ${name} and records no backup`, async ({ page }) => {
        fake.failNext(step, failure);
        await openSettings(page);
        await backUp(page);
        await expect(driveActions(page).getByRole('alert')).toHaveText(message);
        await expect(page.getByText('Last backup: Never')).toBeVisible();
        expect(fake.backups()).toEqual([]);
        await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeEnabled();
      });
    }

    test('offers Drive only online, while Export and Download keep working', async ({ page, context }) => {
      await openSettings(page);
      await context.setOffline(true);
      await expect(driveActions(page)).toContainText('Connect to the internet to use Google Drive.');
      await expect(page.getByRole('button', { name: 'Back up to Drive' })).toBeDisabled();
      await expect(page.getByRole('link', { name: 'Restore from Drive' })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Disconnect' })).toBeDisabled();
      await localDownload(page);
      await expect(page.getByText('Last backup: today')).toBeVisible();
      await context.setOffline(false);
      await expect(page.getByRole('button', { name: 'Back up to Drive' })).toBeEnabled();
      await expect(page.getByRole('link', { name: 'Restore from Drive' })).toBeEnabled();
    });
  });

  test.describe('restoring', () => {
    let fake: GoogleFake;
    test.beforeEach(async ({ page }) => {
      fake = await installGoogleFake(page, { email: EMAIL });
      await seedDriveConnection(page, EMAIL);
    });

    async function showDriveBackups(page: Page): Promise<void> {
      await page.goto('settings');
      await page.getByRole('link', { name: 'Restore from Drive' }).click();
      await expect(page).toHaveURL(/settings\/data-import$/);
      await page.getByRole('button', { name: 'Show Drive backups' }).click();
    }

    test('restores the newest Drive backup through the review, row for row', async ({ page }) => {
      await openSettings(page);
      const incoming = backupFixture();
      await putRows(page, incoming.data as Rows);
      await page.reload();
      await expect(page.getByText(/Last backup:/)).toBeVisible();
      const content = await localDownload(page);
      const envelope = JSON.parse(content) as BackupEnvelope;
      fake.seedBackup('older.txt', JSON.stringify(backupFixture()), { exportedAt: '2020-01-01T00:00:00.000Z' });
      fake.seedBackup('pocket-discipline-newest.txt', content, { exportedAt: envelope.exportedAt });
      await page.getByRole('button', { name: 'Purge database', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Purge', exact: true }).click();
      await expect(page).toHaveURL(/dashboard/);

      await showDriveBackups(page);
      const rows = page.locator('app-drive-backup-list button.row');
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText('pocket-discipline-newest.txt');
      await rows.first().click();
      await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
      await expect(page.locator('.file-name')).toHaveText('pocket-discipline-newest.txt');
      await page.getByRole('button', { name: 'Replace data', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Replace data', exact: true }).click();
      await expect(page).toHaveURL(/dashboard/);

      Object.assign(envelope.data['users'][0] as object, { lastExportedAt: Date.parse(envelope.exportedAt) });
      expect(canonicalStores(await readStores(page, BACKUP_STORES))).toBe(canonicalStores(envelope.data as Rows));
      expect(JSON.parse((await storedConnection(page)) ?? '{}')).toMatchObject({ email: EMAIL });
    });

    test('says so when Drive holds no backups from this app', async ({ page }) => {
      fake.seedBackup('put-there-by-hand.txt', JSON.stringify(backupFixture()), { createdByApp: false });
      await showDriveBackups(page);
      await expect(page.locator('app-drive-backup-list app-empty-state')).toContainText('No backups in Google Drive');
      await expect(page.locator('app-drive-backup-list button.row')).toHaveCount(0);
    });

    test('lists renamed and moved backups and drops trashed ones', async ({ page }) => {
      const renamed = fake.seedBackup('a.txt', JSON.stringify(backupFixture()), {
        exportedAt: '2026-03-02T09:00:00.000Z',
      });
      const moved = fake.seedBackup('moved.txt', JSON.stringify(backupFixture()), {
        exportedAt: '2026-03-01T09:00:00.000Z',
      });
      const trashed = fake.seedBackup('b.txt', JSON.stringify(backupFixture()));
      fake.rename(renamed.id, 'my renamed backup.txt');
      fake.move(moved.id);
      fake.trash(trashed.id);
      await showDriveBackups(page);
      const rows = page.locator('app-drive-backup-list button.row');
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText('my renamed backup.txt');
      await expect(rows.last()).toContainText('moved.txt');
    });

    test('hands an encrypted Drive backup to the import, which asks for its passphrase', async ({ page }) => {
      const passphrase = 'synthetic drive passphrase';
      fake.seedBackup('encrypted.txt', JSON.stringify(await encryptedBackupFixture(passphrase)));
      await showDriveBackups(page);
      await page.locator('app-drive-backup-list button.row').first().click();
      const unlock = page.locator('app-backup-unlock-form');
      await expect(page.getByRole('heading', { name: 'Unlock backup' })).toBeVisible();
      await expect(page.locator('.file-name')).toHaveText('encrypted.txt');
      await expect(page.getByRole('heading', { name: 'Review backup' })).toHaveCount(0);
      await unlock.getByLabel('Passphrase', { exact: true }).fill(passphrase);
      await unlock.getByRole('button', { name: 'Unlock' }).click();
      await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
    });

    test('says a backup deleted since the list loaded is gone, and lists again', async ({ page }) => {
      const gone = fake.seedBackup('gone.txt', JSON.stringify(backupFixture()));
      fake.seedBackup('kept.txt', JSON.stringify(backupFixture()));
      await showDriveBackups(page);
      const rows = page.locator('app-drive-backup-list button.row');
      await expect(rows).toHaveCount(2);
      fake.trash(gone.id);
      await rows.filter({ hasText: 'gone.txt' }).click();
      await expect(page.locator('app-drive-backup-list').getByRole('alert')).toHaveText(
        'That backup is no longer in Drive.',
      );
      await expect(rows).toHaveCount(1);
    });
  });

  test.describe('disconnecting', () => {
    let fake: GoogleFake;
    test.beforeEach(async ({ page }) => {
      fake = await installGoogleFake(page, { email: EMAIL });
      await seedDriveConnection(page, EMAIL);
      await openSettings(page);
      await backUp(page);
      await expect(toast(page)).toContainText('Backed up to Google Drive.');
      await closeToast(page);
    });

    test('withdraws access, forgets the account and leaves the backups in Drive', async ({ page }) => {
      const token = fake.currentToken;
      await page.getByRole('button', { name: 'Disconnect' }).click();
      await expect(toast(page)).toContainText('Google Drive disconnected.');
      await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
      expect(fake.revokes).toEqual([token]);
      expect(fake.backups()).toHaveLength(1);
      expect(fake.requests.filter((request) => request.method === 'DELETE')).toEqual([]);
      expect(await storedConnection(page)).toBeNull();
      await page.reload();
      await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
    });

    test('disconnects anyway, and says how to finish, when Google does not confirm', async ({ page }) => {
      fake.revokeSucceeds = false;
      await page.getByRole('button', { name: 'Disconnect' }).click();
      await expect(toast(page)).toContainText(
        "Disconnected on this device. To remove the app's access fully, use your Google Account's third-party connections.",
      );
      await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
      expect(await storedConnection(page)).toBeNull();
    });

    test('asks to confirm access again after it was removed on Google’s side, and backs up from the next tap', async ({
      page,
    }) => {
      fake.removeAccess();
      await backUp(page);
      await expect(driveActions(page).getByRole('alert')).toHaveText(
        'Google needs you to confirm access again. Try again and allow access.',
      );
      expect(fake.backups()).toHaveLength(1);
      const asked = fake.tokenRequests.length;
      await backUp(page);
      await expect(toast(page)).toContainText('Backed up to Google Drive.');
      expect(fake.tokenRequests.length).toBe(asked + 1);
      expect(fake.backups()).toHaveLength(2);
    });
  });
});
