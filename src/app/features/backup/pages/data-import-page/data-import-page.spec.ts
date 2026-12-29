import { signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { EMPTY, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BackupExportActions } from '../../components/backup-export-actions/backup-export-actions';
import { BackupImportError } from '../../models/backup-import-error.model';
import type { DeviceSnapshot } from '../../models/device-snapshot.model';
import type { DriveBackupEntry } from '../../models/drive-backup-entry.model';
import type { DriveConnection } from '../../models/drive-connection.model';
import type { LockedBackup } from '../../models/locked-backup.model';
import type { ValidatedBackup } from '../../models/validated-backup.model';
import { BackupImportService } from '../../services/backup-import.service';
import { DriveBackupService } from '../../services/drive-backup.service';
import { OnlineStatusService } from '../../services/online-status.service';
import { backupFixture } from '../../testing/backup.fixture';
import { ConfirmService } from '../../../../shared/services/confirm.service';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { DataImportPage } from './data-import-page';

describe('DataImportPage', () => {
  const prepared: ValidatedBackup = {
    envelope: backupFixture(),
    transformed: false,
    counts: { goals: 7 },
    balance: -12,
  };
  const device: DeviceSnapshot = { canonical: 'before', counts: { goals: 3 }, balance: 100 };
  const changedDevice: DeviceSnapshot = { canonical: 'after', counts: { goals: 4 }, balance: 250 };
  const invalid = new BackupImportError('invalid-json', 'Invalid backup.');

  let fixture: ComponentFixture<DataImportPage>;
  let driveConnection: ReturnType<typeof signal<DriveConnection | undefined>>;
  let importer: {
    prepare: ReturnType<typeof vi.fn<(file: File) => Promise<ValidatedBackup | LockedBackup>>>;
    unlock: ReturnType<typeof vi.fn<(locked: LockedBackup, passphrase: string) => Promise<ValidatedBackup>>>;
    snapshot: ReturnType<typeof vi.fn<() => Promise<DeviceSnapshot>>>;
    replace: ReturnType<typeof vi.fn<(backup: ValidatedBackup, baseline: DeviceSnapshot) => Promise<void>>>;
  };
  let fetchBackup: ReturnType<typeof vi.fn<(entry: DriveBackupEntry) => Promise<File>>>;
  let ask: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
  let toast: ReturnType<typeof vi.fn>;

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent.replace(/\s+/g, ' ');
  const picker = () => element().querySelector<HTMLInputElement>('input[type="file"]')!;
  const button = (label: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
      candidate.textContent.replace(/\s+/g, ' ').trim().endsWith(label),
    );
  const headings = () => Array.from(element().querySelectorAll('h2, h3'), (heading) => heading.textContent.trim());
  const alert = () => element().querySelector('[role="alert"]')?.textContent.trim();
  const status = () => element().querySelector('[role="status"]')?.textContent.trim();
  const fileName = () => element().querySelector('.file-name')?.textContent;
  const comparison = (label: string) =>
    Array.from(element().querySelectorAll('.comparison-row'), (row) =>
      Array.from(row.children, (cell) => cell.textContent.trim()),
    ).find(([name]) => name === label);
  const balances = () =>
    Array.from(element().querySelectorAll('.balances app-amount .value'), (amount) => amount.textContent.trim());

  // The fakes settle in promise callbacks, which all run before the next macrotask.
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    return { promise, resolve, reject };
  };
  // What the browser does when the user takes a file in its picker. A picker that was already open still
  // delivers its file after the page disabled the input.
  const chooseFile = async (name = 'backup.txt') => {
    Object.defineProperty(picker(), 'files', { configurable: true, value: [new File(['{}'], name)] });
    picker().dispatchEvent(new Event('change'));
    await settle();
  };
  const click = async (label: string) => {
    button(label)!.click();
    await settle();
  };
  const exportIsBusy = async (busy: boolean) => {
    fixture.debugElement.query(By.directive(BackupExportActions)).triggerEventHandler('busy', busy);
    await settle();
  };

  beforeEach(async () => {
    driveConnection = signal<DriveConnection | undefined>(undefined);
    importer = {
      prepare: vi.fn<(file: File) => Promise<ValidatedBackup | LockedBackup>>().mockResolvedValue(prepared),
      unlock: vi.fn<(locked: LockedBackup, passphrase: string) => Promise<ValidatedBackup>>(),
      snapshot: vi.fn<() => Promise<DeviceSnapshot>>().mockResolvedValue(device),
      replace: vi
        .fn<(backup: ValidatedBackup, baseline: DeviceSnapshot) => Promise<void>>()
        .mockResolvedValue(undefined),
    };
    fetchBackup = vi
      .fn<(entry: DriveBackupEntry) => Promise<File>>()
      .mockImplementation((entry) => Promise.resolve(new File(['{}'], entry.name, { type: 'text/plain' })));
    ask = vi.fn().mockReturnValue(of(true));
    navigate = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    toast = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: BackupImportService, useValue: importer },
        { provide: ConfirmService, useValue: { ask } },
        provideRouter([]),
        { provide: SnackBarService, useValue: { show: toast } },
        {
          provide: DriveBackupService,
          useValue: {
            connection: driveConnection,
            load: vi.fn().mockResolvedValue(undefined),
            listBackups: vi
              .fn()
              .mockResolvedValue([
                { id: 'd1', name: 'drive-backup.txt', exportedAt: '2026-04-01T12:00:00.000Z', size: 2 },
              ]),
            fetchBackup,
          },
        },
        { provide: OnlineStatusService, useValue: { online: signal(true) } },
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate);
    fixture = TestBed.createComponent(DataImportPage);
    await fixture.whenStable();
  });

  describe('choosing a file', () => {
    it('opens the file picker from Choose backup', () => {
      const open = vi.spyOn(picker(), 'click').mockImplementation(() => undefined);

      button('Choose backup')!.click();

      expect(open).toHaveBeenCalled();
    });

    it('names the file and blocks choosing another one while it is checked', async () => {
      const checking = deferred<ValidatedBackup>();
      importer.prepare.mockReturnValue(checking.promise);

      await chooseFile();

      expect(fileName()).toBe('backup.txt');
      expect(status()).toContain('Checking backup…');
      expect(button('Choose backup')?.disabled).toBe(true);
      expect(picker().disabled).toBe(true);

      checking.resolve(prepared);
      await settle();

      expect(status()).toBeUndefined();
      expect(button('Choose backup')?.disabled).toBe(false);
    });

    it('shows what the backup holds next to what this device holds', async () => {
      await chooseFile();

      expect(headings()).toContain('Review backup');
      expect(text()).toContain(`App ${prepared.envelope.appVersion}`);
      expect(comparison('Goals')).toEqual(['Goals', '7', '3']);
      expect(balances()).toEqual(['-12', '100']);
      expect(text()).not.toContain('This older backup was upgraded.');
    });

    it('says when an older backup was upgraded', async () => {
      importer.prepare.mockResolvedValue({ ...prepared, transformed: true });

      await chooseFile();

      expect(text()).toContain('This older backup was upgraded.');
    });

    it('empties the picker, so that the same file can be chosen again', async () => {
      let value = 'C:\\fakepath\\backup.txt';
      Object.defineProperty(picker(), 'value', {
        configurable: true,
        get: () => value,
        set: (next: string) => (value = next),
      });

      await chooseFile();

      expect(picker().value).toBe('');
    });

    it('says why a file is refused and offers no restore', async () => {
      importer.prepare.mockRejectedValue(new Error('This encrypted backup is incomplete or damaged.'));

      await chooseFile();

      expect(alert()).toBe('This encrypted backup is incomplete or damaged.');
      expect(headings()).not.toContain('Review backup');
      expect(button('Replace data')).toBeUndefined();
      expect(button('Choose backup')?.disabled).toBe(false);
    });

    it('offers no restore when the data on this device cannot be read', async () => {
      importer.snapshot.mockRejectedValue(new Error('Read failed'));

      await chooseFile();

      expect(alert()).toBe('Read failed');
      expect(button('Replace data')).toBeUndefined();
    });

    it('drops the previous review as soon as another file is chosen', async () => {
      await chooseFile();
      importer.prepare.mockReturnValue(deferred<ValidatedBackup>().promise);

      await chooseFile('other.txt');

      expect(fileName()).toBe('other.txt');
      expect(headings()).not.toContain('Review backup');
    });

    it('drops the previous refusal as soon as another file is chosen', async () => {
      importer.prepare.mockRejectedValueOnce(invalid);
      await chooseFile();
      importer.prepare.mockReturnValue(deferred<ValidatedBackup>().promise);

      await chooseFile('other.txt');

      expect(alert()).toBeUndefined();
    });

    it('ignores a check that finishes after another file was chosen', async () => {
      const slow = deferred<ValidatedBackup>();
      importer.prepare.mockReturnValueOnce(slow.promise);
      await chooseFile('slow.txt');
      importer.prepare.mockRejectedValueOnce(invalid);
      await chooseFile('other.txt');

      slow.resolve(prepared);
      await settle();

      expect(fileName()).toBe('other.txt');
      expect(alert()).toBe('Invalid backup.');
      expect(headings()).not.toContain('Review backup');
    });

    it('ignores a check that fails after another file was chosen', async () => {
      const slow = deferred<ValidatedBackup>();
      importer.prepare.mockReturnValueOnce(slow.promise);
      await chooseFile('slow.txt');
      await chooseFile('other.txt');

      slow.reject(invalid);
      await settle();

      expect(alert()).toBeUndefined();
      expect(headings()).toContain('Review backup');
    });
  });

  describe('replacing the data', () => {
    beforeEach(async () => {
      await chooseFile();
    });

    it('asks first, as a destructive action', async () => {
      await click('Replace data');

      expect(ask).toHaveBeenCalledWith(
        expect.objectContaining({
          message:
            'All data on this device will be replaced by this backup, including anything changed here since the file was exported.',
          isDestructive: true,
        }),
      );
    });

    it('restores the reviewed backup over the reviewed device data, then opens the dashboard', async () => {
      await click('Replace data');

      expect(importer.replace.mock.calls).toEqual([[prepared, device]]);
      expect(toast).toHaveBeenCalledWith('Data restored.');
      expect(navigate).toHaveBeenCalledWith(['/dashboard']);
      expect(alert()).toBeUndefined();
      expect(button('Replace data')?.disabled).toBe(true);
    });

    it.each([
      ['the user cancels', () => EMPTY],
      ['the question cannot be shown', () => throwError(() => new Error('Dialog failed'))],
    ])('changes nothing and keeps the review when %s', async (_case, answer) => {
      ask.mockImplementation(answer);

      await click('Replace data');

      expect(importer.replace).not.toHaveBeenCalled();
      expect(headings()).toContain('Review backup');
      expect(button('Replace data')?.disabled).toBe(false);
    });

    it('says so, and takes no second tap, while the data is replaced', async () => {
      const replacing = deferred<undefined>();
      importer.replace.mockReturnValue(replacing.promise);

      button('Replace data')!.click();
      button('Replace data')!.click();
      await settle();

      expect(importer.replace).toHaveBeenCalledTimes(1);
      expect(status()).toContain('Replacing data…');
      expect(button('Replace data')?.disabled).toBe(true);
      expect(button('Choose backup')?.disabled).toBe(true);
      expect(button('Export current data')?.disabled).toBe(true);
    });

    it('asks for consent again, on the current data, when this device changed meanwhile', async () => {
      importer.replace.mockRejectedValueOnce(new BackupImportError('device-changed', 'Device changed.'));
      importer.snapshot.mockResolvedValue(changedDevice);

      await click('Replace data');

      expect(alert()).toBe('Device changed.');
      expect(comparison('Goals')).toEqual(['Goals', '7', '4']);
      expect(balances()).toEqual(['-12', '250']);

      await click('Replace data');

      expect(alert()).toBeUndefined();
      expect(importer.replace).toHaveBeenLastCalledWith(prepared, changedDevice);
    });

    it('says the data was preserved when the restore fails, and lets the user try again', async () => {
      importer.replace.mockRejectedValueOnce(new Error('QuotaExceededError'));

      await click('Replace data');

      expect(alert()).toBe('Could not restore the backup. Your data was preserved. Try again.');
      expect(toast).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
      expect(button('Replace data')?.disabled).toBe(false);
    });

    it('stays blocked after a failed restore until this device is read again', async () => {
      const rereading = deferred<DeviceSnapshot>();
      importer.replace.mockRejectedValueOnce(new BackupImportError('device-changed', 'Device changed.'));
      importer.snapshot.mockReturnValueOnce(rereading.promise);

      await click('Replace data');
      expect(button('Replace data')?.disabled).toBe(true);

      rereading.reject(new Error('Read failed'));
      await settle();

      expect(alert()).toBe('Could not load current device data. Select the backup again to retry.');
      expect(button('Replace data')).toBeUndefined();
    });

    it.each<[string, () => Promise<boolean>]>([
      ['fails', () => Promise.reject(new Error('Navigation failed'))],
      ['is refused', () => Promise.resolve(false)],
    ])('says the data is restored when opening the dashboard %s', async (_case, outcome) => {
      navigate.mockImplementation(() => outcome());

      await click('Replace data');

      expect(alert()).toBe('Data restored. Open the dashboard to continue.');
      expect(button('Replace data')?.disabled).toBe(true);
      expect(importer.replace).toHaveBeenCalledTimes(1);
    });
  });

  describe('taking a safety backup during the review', () => {
    beforeEach(async () => {
      await chooseFile();
    });

    it('blocks the page until the export is over and this device is read again', async () => {
      const rereading = deferred<DeviceSnapshot>();
      await exportIsBusy(true);
      expect(button('Replace data')?.disabled).toBe(true);
      expect(button('Choose backup')?.disabled).toBe(true);

      importer.snapshot.mockReturnValueOnce(rereading.promise);
      await exportIsBusy(false);
      expect(button('Replace data')?.disabled).toBe(true);

      rereading.resolve(changedDevice);
      await settle();

      expect(button('Replace data')?.disabled).toBe(false);
      expect(comparison('Goals')).toEqual(['Goals', '7', '4']);
      expect(importer.replace).not.toHaveBeenCalled();
    });

    it('ignores a file from a picker left open while the export runs', async () => {
      await exportIsBusy(true);

      await chooseFile('other.txt');

      expect(fileName()).toBe('backup.txt');
      expect(importer.prepare).toHaveBeenCalledTimes(1);
    });
  });

  describe('with an encrypted backup', () => {
    const { data: _data, encrypted: _encrypted, ...header } = backupFixture();
    const locked: LockedBackup = {
      locked: true,
      header,
      encryption: {
        algorithm: 'AES-256-GCM',
        kdf: 'PBKDF2-SHA-256',
        iterations: 600000,
        salt: 'AAECAwQFBgcICQoLDA0ODw==',
        iv: 'oKGio6Slpqeoqaqr',
        ciphertext: 'T67YKtWI+GkcXH8ueBRpvv/Dn00z0ByfKgELWgeKO09aNRVQ',
      },
    };
    const wrong = 'Wrong passphrase, or the file is damaged. Check the passphrase and try again.';
    const unlockForm = () => element().querySelector('app-backup-unlock-form');
    const unlockWith = async (passphrase: string) => {
      const field = unlockForm()!.querySelector('input')!;
      field.value = passphrase;
      field.dispatchEvent(new Event('input'));
      await settle();
      await click('Unlock');
    };

    beforeEach(async () => {
      importer.prepare.mockResolvedValue(locked);
      await chooseFile();
    });

    it('shows the export time and app version and asks for the passphrase, with no review yet', () => {
      expect(headings()).toContain('Unlock backup');
      expect(text()).toContain(`App ${header.appVersion}`);
      expect(text()).toContain('This backup is locked. Type the passphrase it was made with.');
      expect(unlockForm()).not.toBeNull();
      expect(headings()).not.toContain('Review backup');
      expect(button('Replace data')).toBeUndefined();
      expect(button('Export current data')).toBeUndefined();
    });

    it('says so and blocks the page while unlocking', async () => {
      importer.unlock.mockReturnValue(deferred<ValidatedBackup>().promise);

      await unlockWith('synthetic passphrase');

      expect(importer.unlock).toHaveBeenCalledWith(locked, 'synthetic passphrase');
      expect(status()).toContain('Unlocking backup…');
      expect(button('Unlock')?.disabled).toBe(true);
      expect(button('Choose backup')?.disabled).toBe(true);
    });

    it('keeps the file and the form after a wrong passphrase, and clears the message on the next try', async () => {
      importer.unlock.mockRejectedValueOnce(new BackupImportError('wrong-passphrase', wrong));

      await unlockWith('wrong guess');

      expect(unlockForm()?.querySelector('[role="alert"]')?.textContent).toContain(wrong);
      expect(element().querySelectorAll('[role="alert"]')).toHaveLength(1);
      expect(fileName()).toBe('backup.txt');

      importer.unlock.mockReturnValue(deferred<ValidatedBackup>().promise);
      await unlockWith('synthetic passphrase');

      expect(alert()).toBeUndefined();
    });

    it('forgets a wrong passphrase when another locked file is chosen', async () => {
      importer.unlock.mockRejectedValueOnce(new BackupImportError('wrong-passphrase', wrong));
      await unlockWith('wrong guess');

      await chooseFile('other.txt');

      expect(unlockForm()).not.toBeNull();
      expect(alert()).toBeUndefined();
    });

    it('shows the review once the right passphrase unlocks it', async () => {
      importer.unlock.mockResolvedValue(prepared);

      await unlockWith('synthetic passphrase');

      expect(headings()).toContain('Review backup');
      expect(headings()).not.toContain('Unlock backup');
      expect(comparison('Goals')).toEqual(['Goals', '7', '3']);
      expect(button('Replace data')?.disabled).toBe(false);
    });

    it('treats a failure after decryption as a refusal of the file', async () => {
      importer.unlock.mockRejectedValue(new BackupImportError('invalid-row', 'Invalid or missing field.'));

      await unlockWith('synthetic passphrase');

      expect(alert()).toBe('Invalid or missing field.');
      expect(headings()).not.toContain('Unlock backup');
      expect(button('Choose backup')?.disabled).toBe(false);
    });

    it.each([
      [
        'succeeds',
        (unlocking: ReturnType<typeof deferred<ValidatedBackup>>) => {
          unlocking.resolve(prepared);
        },
      ],
      [
        'fails',
        (unlocking: ReturnType<typeof deferred<ValidatedBackup>>) => {
          unlocking.reject(new BackupImportError('invalid-row', 'Invalid or missing field.'));
        },
      ],
    ])('ignores an unlock that %s after another file was chosen', async (_case, finish) => {
      const unlocking = deferred<ValidatedBackup>();
      importer.unlock.mockReturnValue(unlocking.promise);
      await unlockWith('synthetic passphrase');
      importer.prepare.mockResolvedValueOnce({ ...prepared, counts: { goals: 9 } });
      await chooseFile('other.txt');

      finish(unlocking);
      await settle();

      expect(fileName()).toBe('other.txt');
      expect(alert()).toBeUndefined();
      expect(comparison('Goals')).toEqual(['Goals', '9', '3']);
      expect(headings()).not.toContain('Unlock backup');
    });
  });

  describe('with a backup from Google Drive', () => {
    const pickFromDrive = async () => {
      await click('Show Drive backups');
      element().querySelector<HTMLButtonElement>('button.row')!.click();
      await settle();
    };

    it('shows no Drive card on a device that is not connected', () => {
      expect(headings()).not.toContain('From Google Drive');
    });

    describe('on a connected device', () => {
      beforeEach(async () => {
        driveConnection.set({ email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 });
        await fixture.whenStable();
      });

      it('checks and reviews a picked backup exactly like a chosen file', async () => {
        await pickFromDrive();

        expect(importer.prepare).toHaveBeenCalledWith(expect.objectContaining({ name: 'drive-backup.txt' }));
        expect(fileName()).toBe('drive-backup.txt');
        expect(headings()).toContain('Review backup');
      });

      it('blocks the rest of the page during a download', async () => {
        await chooseFile();
        const download = deferred<File>();
        fetchBackup.mockReturnValue(download.promise);

        await pickFromDrive();

        expect(button('Choose backup')?.disabled).toBe(true);
        expect(button('Export current data')?.disabled).toBe(true);
        expect(button('Replace data')?.disabled).toBe(true);

        download.resolve(new File(['{}'], 'drive-backup.txt'));
        await settle();

        expect(fileName()).toBe('drive-backup.txt');
        expect(button('Replace data')?.disabled).toBe(false);
      });
    });
  });

  it('neither announces the restore nor opens the dashboard once the user left the page', async () => {
    const replacing = deferred<undefined>();
    importer.replace.mockReturnValue(replacing.promise);
    await chooseFile();
    await click('Replace data');
    fixture.destroy();

    replacing.resolve(undefined);
    await new Promise((resolve) => setTimeout(resolve));

    expect(toast).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
