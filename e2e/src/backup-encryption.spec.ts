import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { BackupEnvelope } from '../../src/app/features/backup/models/backup-envelope.model';
import type { EncryptedBackupEnvelope } from '../../src/app/features/backup/models/encrypted-backup-envelope.model';
import { BACKUP_ENCRYPTION_STORAGE_KEY } from '../../src/app/features/backup/constants/backup-encryption.const';
import { DRIVE_CONNECTION_STORAGE_KEY } from '../../src/app/features/backup/constants/google-drive.const';
import { backupFixture } from '../../src/app/features/backup/testing/backup.fixture';
import { encryptedBackupFixture } from '../../src/app/features/backup/testing/encrypted-backup.fixture';
import { BACKUP_STORES, canonicalStores, importFile } from './backup-import.fixture';
import { openDialog } from './dialog';
import { installGoogleFake, seedDriveConnection } from './google-drive.fake';
import { putRows, readStores } from './indexed-db';
import type { Rows } from './indexed-db';

// Synthetic only: the contract's known-answer passphrase and obviously fake strings.
const PASSPHRASE = 'Мій пароль ї 2026';
const WRONG = 'Wrong passphrase, or the file is damaged. Check the passphrase and try again.';
const EMAIL = 'synthetic.tester@example.com';

const toggle = (page: Page) => page.getByRole('switch', { name: 'Encrypt backups' });
const passphraseDialog = (page: Page) => page.locator('app-backup-passphrase-dialog');
const firstField = (page: Page) => passphraseDialog(page).getByLabel('Passphrase', { exact: true });
const unlockForm = (page: Page) => page.locator('app-backup-unlock-form');
const downloadButton = (page: Page) => page.getByRole('button', { name: 'Download', exact: true });
const lastBackup = (page: Page) => page.locator('.last-backup');

async function openSettings(page: Page): Promise<void> {
  await page.goto('settings');
  await expect(lastBackup(page)).toBeVisible();
}

async function turnOnEncryption(page: Page): Promise<void> {
  await toggle(page).click();
  await expect(toggle(page)).toBeChecked();
}

async function typePassphrase(page: Page, trigger: Locator, passphrase: string, confirmation = passphrase) {
  await openDialog(trigger, firstField(page));
  await firstField(page).fill(passphrase);
  await passphraseDialog(page).getByLabel('Type it again').fill(confirmation);
  await passphraseDialog(page).getByRole('button', { name: 'Lock and continue' }).click();
}

async function encryptedDownload(page: Page, passphrase = PASSPHRASE): Promise<string> {
  const downloading = page.waitForEvent('download');
  await typePassphrase(page, downloadButton(page), passphrase);
  return readFile(await (await downloading).path(), 'utf8');
}

async function purge(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Purge database', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Purge', exact: true }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function openImport(page: Page): Promise<void> {
  await openSettings(page);
  await page.getByRole('link', { name: 'Import data', exact: true }).click();
  await expect(page.locator('app-data-import-page .choose-button')).toBeVisible();
}

async function pick(page: Page, envelope: unknown, name = 'synthetic-backup.txt'): Promise<void> {
  await page.locator('app-data-import-page input[type="file"]').setInputFiles(importFile(envelope, name));
}

async function unlock(page: Page, passphrase: string): Promise<void> {
  await unlockForm(page).getByLabel('Passphrase', { exact: true }).fill(passphrase);
  await unlockForm(page).getByRole('button', { name: 'Unlock' }).click();
}

async function replaceData(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Replace data', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Replace data', exact: true }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function seedHistory(page: Page): Promise<BackupEnvelope> {
  const incoming = backupFixture();
  await putRows(page, incoming.data as Rows);
  await page.reload();
  await expect(lastBackup(page)).toBeVisible();
  return incoming;
}

test.describe('Backup encryption', () => {
  test.describe('making an encrypted backup', () => {
    test.beforeEach(async ({ page }) => {
      await openSettings(page);
    });

    test('turns on, explains what it means, and stays on after a reload', async ({ page }) => {
      await expect(toggle(page)).not.toBeChecked();
      await expect(page.locator('app-backup-card .note').first()).toContainText('The file is not encrypted.');
      await turnOnEncryption(page);
      await expect(page.locator('app-backup-card')).toContainText('If you forget it, nobody can open that backup');
      await page.reload();
      await expect(toggle(page)).toBeChecked();
      expect(await page.evaluate((key) => localStorage.getItem(key), BACKUP_ENCRYPTION_STORAGE_KEY)).toBe('on');
    });

    test('makes no file for a short passphrase, a mismatch or a cancelled dialog', async ({ page }) => {
      await turnOnEncryption(page);
      let downloads = 0;
      page.on('download', () => downloads++);

      await typePassphrase(page, downloadButton(page), 'short');
      await expect(passphraseDialog(page)).toContainText('Use at least 8 characters.');
      await firstField(page).fill('synthetic passphrase');
      await passphraseDialog(page).getByLabel('Type it again').fill('synthetic passphrasE');
      await expect(passphraseDialog(page)).toContainText("The passphrases don't match.");
      await passphraseDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(passphraseDialog(page)).toHaveCount(0);

      await openDialog(downloadButton(page), firstField(page));
      await page.keyboard.press('Escape');
      await expect(passphraseDialog(page)).toHaveCount(0);

      await expect(downloadButton(page)).toBeEnabled();
      expect(downloads).toBe(0);
      await expect(lastBackup(page)).toHaveText('Last backup: Never');
    });

    test('downloads a file whose data cannot be read without the passphrase', { tag: '@smoke' }, async ({ page }) => {
      await seedHistory(page);
      await turnOnEncryption(page);
      const text = await encryptedDownload(page);
      const envelope = JSON.parse(text) as EncryptedBackupEnvelope;
      expect(envelope).toMatchObject({ format: 'pocket-discipline-backup', formatVersion: 1, encrypted: true });
      expect(envelope).not.toHaveProperty('data');
      expect(Date.parse(envelope.exportedAt)).toBeGreaterThan(0);
      // Short titles could turn up in random base64 by chance, so the ciphertext is checked by shape instead.
      const { ciphertext, ...block } = envelope.encryption;
      expect(ciphertext).toMatch(/^[A-Za-z0-9+/]+=*$/);
      const readable = JSON.stringify({ ...envelope, encryption: block });
      for (const secret of [
        ...BACKUP_STORES,
        'Synthetic profile',
        'Read',
        'Learn',
        'Walk',
        'Tea',
        'Book',
        '2024-02-29',
        'balance',
      ])
        expect(readable, secret).not.toContain(secret);
      await expect(page.locator('simple-snack-bar')).toContainText('Backup saved.');
      await expect(lastBackup(page)).toHaveText('Last backup: today');
    });

    test('writes plain files again once it is turned off', async ({ page }) => {
      await turnOnEncryption(page);
      await toggle(page).click();
      await expect(toggle(page)).not.toBeChecked();
      const downloading = page.waitForEvent('download');
      await downloadButton(page).click();
      const envelope = JSON.parse(await readFile(await (await downloading).path(), 'utf8')) as BackupEnvelope;
      expect(envelope.encrypted).toBe(false);
      expect(Object.keys(envelope.data)).toEqual(expect.arrayContaining(BACKUP_STORES));
      await expect(passphraseDialog(page)).toHaveCount(0);
    });

    test('asks for a passphrase for the safety export on the import page', async ({ page }) => {
      await turnOnEncryption(page);
      await openImport(page);
      await pick(page, backupFixture());
      await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
      await openDialog(page.getByRole('button', { name: 'Export current data', exact: true }), firstField(page));
      await passphraseDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(passphraseDialog(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Export current data', exact: true })).toBeEnabled();
    });
  });

  test.describe('backing up to Drive', () => {
    test('asks for a passphrase and stores an encrypted file; a cancelled dialog stores nothing', async ({ page }) => {
      const fake = await installGoogleFake(page, { email: EMAIL });
      await seedDriveConnection(page, EMAIL);
      await openSettings(page);
      await turnOnEncryption(page);

      await openDialog(page.getByRole('button', { name: 'Back up to Drive' }), firstField(page));
      await passphraseDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('button', { name: 'Back up to Drive' })).toBeEnabled();
      expect(fake.backups()).toEqual([]);
      await expect(lastBackup(page)).toHaveText('Last backup: Never');

      await typePassphrase(page, page.getByRole('button', { name: 'Back up to Drive' }), PASSPHRASE);
      await expect(page.locator('simple-snack-bar')).toContainText('Backed up to Google Drive.');
      expect(fake.backups()).toHaveLength(1);
      expect(JSON.parse(fake.backups()[0].content)).toMatchObject({ encrypted: true });
      await expect(lastBackup(page)).toHaveText('Last backup: today');
    });
  });

  test.describe('restoring an encrypted backup', () => {
    test('round trip: encrypted download, purge, wrong passphrases, then the right one', async ({ page }) => {
      await openSettings(page);
      await seedHistory(page);
      await turnOnEncryption(page);
      const before = await readStores(page, BACKUP_STORES);
      const text = await encryptedDownload(page);
      const envelope = JSON.parse(text) as EncryptedBackupEnvelope;
      await purge(page);
      await openImport(page);
      const purged = await readStores(page, BACKUP_STORES);

      await pick(page, envelope);
      await expect(page.getByRole('heading', { name: 'Unlock backup' })).toBeVisible();
      await expect(page.locator('app-data-import-page')).toContainText(`App ${envelope.appVersion}`);
      await expect(page.getByRole('heading', { name: 'Review backup' })).toHaveCount(0);
      for (const attempt of ['wrong guess 1', 'wrong guess 2', 'wrong guess 3']) {
        await unlock(page, attempt);
        await expect(unlockForm(page).getByRole('alert')).toHaveText(WRONG);
        await expect(page.locator('.file-name')).toHaveText('synthetic-backup.txt');
        expect(await readStores(page, BACKUP_STORES)).toEqual(purged);
      }
      await unlock(page, PASSPHRASE);
      await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Unlock backup' })).toHaveCount(0);
      await replaceData(page);

      Object.assign(before['users'][0], { lastExportedAt: Date.parse(envelope.exportedAt) });
      expect(canonicalStores(await readStores(page, BACKUP_STORES))).toBe(canonicalStores(before));
      await openSettings(page);
      await expect(toggle(page)).toBeChecked();
    });

    test('opens a file written straight from the contract', async ({ page }) => {
      await openImport(page);
      await pick(page, await encryptedBackupFixture(PASSPHRASE));
      await unlock(page, PASSPHRASE);
      await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
    });

    test('refuses a file whose readable header was edited', async ({ page }) => {
      await openImport(page);
      const edited = await encryptedBackupFixture(PASSPHRASE);
      edited.exportedAt = '2020-01-01T00:00:00.000Z';
      await pick(page, edited);
      await unlock(page, PASSPHRASE);
      await expect(unlockForm(page).getByRole('alert')).toHaveText(WRONG);
      await expect(page.getByRole('heading', { name: 'Review backup' })).toHaveCount(0);
    });

    test('refuses an unknown method or a missing block before asking for a passphrase', async ({ page }) => {
      await openImport(page);
      const unknown = await encryptedBackupFixture(PASSPHRASE);
      await pick(page, { ...unknown, encryption: { ...unknown.encryption, algorithm: 'ChaCha20-Poly1305' } });
      await expect(page.locator('app-data-import-page').getByRole('alert')).toHaveText(
        'Update the app first to import this backup.',
      );
      await expect(unlockForm(page)).toHaveCount(0);
      const { encryption: _encryption, ...missing } = unknown;
      await pick(page, missing, 'missing-block.txt');
      await expect(page.locator('app-data-import-page').getByRole('alert')).toHaveText(
        'This encrypted backup is incomplete or damaged.',
      );
      await expect(unlockForm(page)).toHaveCount(0);
    });

    test('imports a plain file with no prompt while encryption is on, and keeps the setting', async ({ page }) => {
      await openSettings(page);
      await turnOnEncryption(page);
      await openImport(page);
      await pick(page, backupFixture());
      await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
      await expect(unlockForm(page)).toHaveCount(0);
      await replaceData(page);
      await openSettings(page);
      await expect(toggle(page)).toBeChecked();
    });

    // The dev server serves no service worker, so the dashboard chunk the restore navigates to
    // cannot load offline here; the restore itself is checked in the database.
    test('unlocks and restores offline', async ({ page, context }) => {
      await openImport(page);
      const plain = backupFixture();
      const file = await encryptedBackupFixture(PASSPHRASE, plain);
      await context.setOffline(true);
      await pick(page, file);
      await unlock(page, PASSPHRASE);
      await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
      await page.getByRole('button', { name: 'Replace data', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Replace data', exact: true }).click();
      await expect.poll(async () => (await readStores(page, ['tasks']))['tasks']).toEqual(plain.data['tasks']);
      await context.setOffline(false);
    });
  });

  test('the card note, the explanation and the Drive note change together', async ({ page }) => {
    await installGoogleFake(page, { email: EMAIL });
    await openSettings(page);
    const card = page.locator('app-backup-card');
    const drive = page.locator('app-drive-backup-actions');
    await turnOnEncryption(page);
    await expect(card.locator('.note').first()).toContainText('Each backup is locked with a passphrase you type');
    await expect(card).toContainText('The file still shows when it was made and by which app version.');
    await expect(drive).toContainText('Each backup is locked with a passphrase.');
    await toggle(page).click();
    await expect(card.locator('.note').first()).toContainText('The file is not encrypted.');
    await expect(card).not.toContainText('The file still shows when it was made');
    await expect(drive).toContainText('The files there are not encrypted.');

    await page.evaluate(
      ({ key, email }) => {
        localStorage.setItem(key, JSON.stringify({ email, displayName: 'Synthetic', connectedAt: 1 }));
      },
      { key: DRIVE_CONNECTION_STORAGE_KEY, email: EMAIL },
    );
    await page.reload();
    await expect(drive).toContainText('Backups to Drive are not encrypted.');
    await turnOnEncryption(page);
    await expect(drive).toContainText('Backups to Drive are locked with a passphrase.');
    await expect(card).toContainText('nobody can open that backup');
  });

  test('leaves the passphrase in no storage, log or request', async ({ page }) => {
    const marker = 'synthetic-marker-passphrase-7d3f';
    const seen: string[] = [];
    page.on('console', (message) => seen.push(message.text()));
    page.on('request', (request) => seen.push(request.url(), request.postData() ?? ''));
    const fake = await installGoogleFake(page, { email: EMAIL });
    await seedDriveConnection(page, EMAIL);
    await openSettings(page);
    await seedHistory(page);
    await turnOnEncryption(page);

    await typePassphrase(page, page.getByRole('button', { name: 'Back up to Drive' }), marker);
    await expect(page.locator('simple-snack-bar')).toContainText('Backed up to Google Drive.');
    const downloaded = await encryptedDownload(page, marker);
    await purge(page);
    await openImport(page);
    await page.getByRole('button', { name: 'Show Drive backups' }).click();
    await page.locator('app-drive-backup-list button.row').first().click();
    await unlock(page, `${marker}-wrong`);
    await expect(unlockForm(page).getByRole('alert')).toHaveText(WRONG);
    await unlock(page, marker);
    await expect(page.getByRole('heading', { name: 'Review backup' })).toBeVisible();
    await replaceData(page);

    const storage = await page.evaluate(() => Object.values(localStorage).join('\n'));
    const stores = JSON.stringify(await readStores(page, BACKUP_STORES));
    for (const [place, text] of [
      ['localStorage', storage],
      ['IndexedDB', stores],
      ['console and requests', seen.join('\n')],
      ['the downloaded file', downloaded],
      ['the Drive file', fake.backups()[0].content],
    ])
      expect(text, place).not.toContain(marker);
  });
});
