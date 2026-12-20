import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { BackupImportError } from '../../models/backup-import-error.model';
import { BackupImportService } from '../../services/backup-import.service';
import type { ValidatedBackup } from '../../models/validated-backup.model';
import type { LockedBackup } from '../../models/locked-backup.model';
import { backupFixture } from '../../testing/backup.fixture';
import { DataImportPage } from './data-import-page';
import { of, EMPTY } from 'rxjs';
import { Router } from '@angular/router';
import { ConfirmService } from '../../../../shared/services/confirm.service';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import type { DeviceSnapshot } from '../../models/device-snapshot.model';
import { signal } from '@angular/core';
import type { DriveBackupEntry } from '../../models/drive-backup-entry.model';
import type { DriveConnection } from '../../models/drive-connection.model';
import { DriveBackupService } from '../../services/drive-backup.service';
import { OnlineStatusService } from '../../services/online-status.service';

describe('DataImportPage', () => {
  const prepared: ValidatedBackup = { envelope: backupFixture(), transformed: false, counts: {}, balance: -12 };
  const driveEntry: DriveBackupEntry = {
    id: 'd1',
    name: 'drive-backup.txt',
    exportedAt: '2026-04-01T12:00:00.000Z',
    size: 2,
  };
  function setup(connection?: DriveConnection) {
    const fetchBackup = vi
      .fn<(entry: DriveBackupEntry) => Promise<File>>()
      .mockImplementation((entry) => Promise.resolve(new File(['{}'], entry.name, { type: 'text/plain' })));
    const driveBackup = {
      connection: signal(connection),
      load: vi.fn().mockResolvedValue(undefined),
      listBackups: vi.fn().mockResolvedValue([driveEntry]),
      fetchBackup,
    };
    const prepare = vi.fn<(file: File) => Promise<ValidatedBackup | LockedBackup>>().mockResolvedValue(prepared);
    const unlock = vi.fn<(locked: LockedBackup, passphrase: string) => Promise<ValidatedBackup>>();
    const baseline: DeviceSnapshot = { canonical: 'baseline', counts: {}, balance: 100 };
    const snapshot = vi.fn().mockResolvedValue(baseline);
    const replace = vi.fn().mockResolvedValue(undefined);
    const ask = vi.fn().mockReturnValue(of(true));
    const navigate = vi.fn().mockResolvedValue(true);
    const show = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: BackupImportService, useValue: { prepare, unlock, snapshot, replace } },
        { provide: ConfirmService, useValue: { ask } },
        { provide: Router, useValue: { navigate } },
        { provide: SnackBarService, useValue: { show } },
        { provide: DriveBackupService, useValue: driveBackup },
        { provide: OnlineStatusService, useValue: { online: signal(true) } },
      ],
    });
    const fixture = TestBed.createComponent(DataImportPage);
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['{}'], 'backup.txt')] });
    return { fixture, input, prepare, unlock, snapshot, replace, ask, navigate, show, fetchBackup };
  }
  it('clears previous eligibility immediately and ignores stale selection results', async () => {
    const { fixture, input, prepare } = setup();
    let resolve!: (value: ValidatedBackup) => void;
    prepare.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const first = fixture.componentInstance.pickFile(input);
    prepare.mockRejectedValueOnce(new BackupImportError('invalid-json', 'Invalid backup.'));
    await fixture.componentInstance.pickFile(input);
    resolve(prepared);
    await first;
    expect(fixture.componentInstance.prepared()).toBeUndefined();
    expect(fixture.componentInstance.error()).toBe('Invalid backup.');
  });
  it('ignores a read result after destruction', async () => {
    const { fixture, input, prepare } = setup();
    let resolve!: (value: ValidatedBackup) => void;
    prepare.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const checking = fixture.componentInstance.pickFile(input);
    fixture.destroy();
    resolve(prepared);
    await checking;
    expect(fixture.componentInstance.prepared()).toBeUndefined();
  });
  it.each([
    'Could not read this backup.',
    'This encrypted backup is incomplete or damaged.',
    'Update the app first to import this backup.',
  ])('shows rejection without eligibility: %s', async (message) => {
    const { fixture, input, prepare } = setup();
    prepare.mockRejectedValue(new Error(message));
    await fixture.componentInstance.pickFile(input);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(fixture.componentInstance.prepared()).toBeUndefined();
  });
  it('opens the picker from Choose backup, shows the file name and blocks reselection while checking', async () => {
    const { fixture, input, prepare } = setup();
    const element = fixture.nativeElement as HTMLElement;
    const choose = [...element.querySelectorAll('button')].find((button) =>
      button.textContent.includes('Choose backup'),
    )!;
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    choose.click();
    expect(click).toHaveBeenCalledTimes(1);
    let resolve!: (value: ValidatedBackup) => void;
    prepare.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const checking = fixture.componentInstance.pickFile(input);
    fixture.detectChanges();
    expect(choose.disabled).toBe(true);
    expect(element.querySelector('.file-name')?.textContent).toContain('backup.txt');
    resolve(prepared);
    await checking;
    fixture.detectChanges();
    expect(choose.disabled).toBe(false);
  });
  it('resets the picker and permits selecting the same file again', async () => {
    const { fixture, input, prepare } = setup();
    await fixture.componentInstance.pickFile(input);
    expect(input.value).toBe('');
    await fixture.componentInstance.pickFile(input);
    expect(prepare).toHaveBeenCalledTimes(2);
  });
  it('uses explicit destructive consent and handles cancellation without an emission', async () => {
    const { fixture, input, ask, replace } = setup();
    await fixture.componentInstance.pickFile(input);
    ask.mockReturnValue(EMPTY);
    await fixture.componentInstance.restore();
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          'All data on this device will be replaced by this backup, including anything changed here since the file was exported.',
        isDestructive: true,
      }),
    );
    expect(replace).not.toHaveBeenCalled();
    expect(fixture.componentInstance.state()).toBe('review');
  });
  it('refuses restore when current data cannot be loaded', async () => {
    const { fixture, input, snapshot, replace } = setup();
    snapshot.mockRejectedValue(new Error('Read failed'));
    await fixture.componentInstance.pickFile(input);
    await fixture.componentInstance.restore();
    expect(replace).not.toHaveBeenCalled();
    expect(fixture.componentInstance.comparison()).toBeUndefined();
  });
  it('refreshes changed consent and blocks duplicate replacement taps', async () => {
    const { fixture, input, replace, snapshot } = setup();
    await fixture.componentInstance.pickFile(input);
    replace.mockRejectedValueOnce(new BackupImportError('device-changed', 'Device changed.'));
    await Promise.all([fixture.componentInstance.restore(), fixture.componentInstance.restore()]);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(snapshot).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.state()).toBe('review');
  });
  it('keeps Replace blocked while a failed restore re-reads the device and keeps a re-read failure', async () => {
    const { fixture, input, replace, snapshot } = setup();
    await fixture.componentInstance.pickFile(input);
    replace.mockRejectedValueOnce(new BackupImportError('device-changed', 'Device changed.'));
    let fail!: (error: Error) => void;
    snapshot.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    const restoring = fixture.componentInstance.restore();
    await vi.waitFor(() => {
      expect(snapshot).toHaveBeenCalledTimes(2);
    });
    expect(fixture.componentInstance.busy()).toBe(true);
    await fixture.componentInstance.restore();
    expect(replace).toHaveBeenCalledTimes(1);
    fail(new Error('Read failed'));
    await restoring;
    expect(fixture.componentInstance.comparison()).toBeUndefined();
    expect(fixture.componentInstance.error()).toBe(
      'Could not load current device data. Select the backup again to retry.',
    );
  });
  it('keeps the committed result when navigation fails', async () => {
    const { fixture, input, navigate, replace } = setup();
    await fixture.componentInstance.pickFile(input);
    navigate.mockRejectedValue(new Error('Navigation failed'));
    await fixture.componentInstance.restore();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.state()).toBe('success');
    expect(fixture.componentInstance.error()).toBe('Data restored. Open the dashboard to continue.');
  });
  it('retains the incoming selection and refreshes review after safety export without restoring', async () => {
    const { fixture, input, replace, snapshot } = setup();
    await fixture.componentInstance.pickFile(input);
    await fixture.componentInstance.exportBusy(true);
    expect(fixture.componentInstance.busy()).toBe(true);
    await fixture.componentInstance.exportBusy(false);
    expect(snapshot).toHaveBeenCalledTimes(2);
    expect(replace).not.toHaveBeenCalled();
    expect(fixture.componentInstance.prepared()).toBe(prepared);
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
    const element = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
    const text = (fixture: { nativeElement: unknown }) => element(fixture).textContent.replace(/\s+/g, ' ');
    const headings = (fixture: { nativeElement: unknown }) =>
      [...element(fixture).querySelectorAll('h2, h3')].map((heading) => heading.textContent.trim());
    const lockedSetup = async () => {
      const context = setup();
      context.prepare.mockResolvedValue(locked);
      await context.fixture.componentInstance.pickFile(context.input);
      context.fixture.detectChanges();
      return context;
    };

    it('shows the export time and app version and asks for the passphrase, with no review yet', async () => {
      const { fixture } = await lockedSetup();
      expect(fixture.componentInstance.state()).toBe('locked');
      expect(headings(fixture)).toContain('Unlock backup');
      expect(text(fixture)).toContain(`App ${header.appVersion}`);
      expect(text(fixture)).toContain('This backup is locked. Type the passphrase it was made with.');
      expect(element(fixture).querySelector('app-backup-unlock-form')).not.toBeNull();
      expect(headings(fixture)).not.toContain('Review backup');
      expect(text(fixture)).not.toContain('Replace data');
      expect(text(fixture)).not.toContain('Export current data');
    });

    it('is busy and says so while unlocking', async () => {
      const { fixture, unlock } = await lockedSetup();
      unlock.mockReturnValue(new Promise(() => undefined));
      void fixture.componentInstance.unlock('synthetic passphrase');
      fixture.detectChanges();
      expect(unlock).toHaveBeenCalledWith(locked, 'synthetic passphrase');
      expect(fixture.componentInstance.state()).toBe('unlocking');
      expect(fixture.componentInstance.busy()).toBe(true);
      expect(element(fixture).querySelector('[role="status"]')?.textContent).toContain('Unlocking backup…');
    });

    it('returns to the unlock form with the message after a wrong passphrase, keeping the file', async () => {
      const { fixture, unlock } = await lockedSetup();
      unlock.mockRejectedValue(new BackupImportError('wrong-passphrase', wrong));
      await fixture.componentInstance.unlock('wrong guess');
      fixture.detectChanges();
      expect(fixture.componentInstance.state()).toBe('locked');
      expect(element(fixture).querySelector('app-backup-unlock-form [role="alert"]')?.textContent).toContain(wrong);
      expect(fixture.componentInstance.filename()).toBe('backup.txt');
      expect(fixture.componentInstance.error()).toBeUndefined();
    });

    it('shows the review once the right passphrase unlocks it', async () => {
      const { fixture, unlock } = await lockedSetup();
      unlock.mockResolvedValue(prepared);
      await fixture.componentInstance.unlock('synthetic passphrase');
      fixture.detectChanges();
      expect(fixture.componentInstance.state()).toBe('review');
      expect(fixture.componentInstance.prepared()).toBe(prepared);
      expect(headings(fixture)).toContain('Review backup');
      expect(headings(fixture)).not.toContain('Unlock backup');
    });

    it('treats a failure after decryption as a refusal of the file', async () => {
      const { fixture, unlock } = await lockedSetup();
      unlock.mockRejectedValue(new BackupImportError('invalid-row', 'Invalid or missing field.'));
      await fixture.componentInstance.unlock('synthetic passphrase');
      fixture.detectChanges();
      expect(fixture.componentInstance.state()).toBe('error');
      expect(fixture.componentInstance.error()).toBe('Invalid or missing field.');
      expect(headings(fixture)).not.toContain('Unlock backup');
    });

    it('discards a late unlock result once another file is picked', async () => {
      const { fixture, unlock, prepare } = await lockedSetup();
      let resolve!: (value: ValidatedBackup) => void;
      unlock.mockReturnValue(
        new Promise((done) => {
          resolve = done;
        }),
      );
      const unlocking = fixture.componentInstance.unlock('synthetic passphrase');
      prepare.mockRejectedValueOnce(new BackupImportError('invalid-json', 'Invalid backup.'));
      await fixture.componentInstance.selectFile(new File(['{}'], 'other.txt'));
      resolve(prepared);
      await unlocking;
      expect(fixture.componentInstance.prepared()).toBeUndefined();
      expect(fixture.componentInstance.state()).toBe('error');
      expect(fixture.componentInstance.filename()).toBe('other.txt');
    });

    it('locks an encrypted backup from Google Drive the same way', async () => {
      const { fixture, prepare } = setup();
      prepare.mockResolvedValue(locked);
      await fixture.componentInstance.selectFile(new File(['{}'], 'drive-backup.txt'));
      fixture.detectChanges();
      expect(fixture.componentInstance.state()).toBe('locked');
      expect(headings(fixture)).toContain('Unlock backup');
    });

    it('skips the unlock step for a plain backup', async () => {
      const { fixture, input, unlock } = setup();
      await fixture.componentInstance.pickFile(input);
      fixture.detectChanges();
      expect(fixture.componentInstance.state()).toBe('review');
      expect(headings(fixture)).not.toContain('Unlock backup');
      expect(unlock).not.toHaveBeenCalled();
    });
  });

  describe('with a backup from Google Drive', () => {
    const account: DriveConnection = { email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 };
    const element = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
    const button = (fixture: { nativeElement: unknown }, label: string) =>
      Array.from(element(fixture).querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
        candidate.textContent.includes(label),
      );
    const pickFromDrive = async (fixture: ReturnType<typeof setup>['fixture']) => {
      button(fixture, 'Show Drive backups')?.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(element(fixture).querySelector('button.row')).not.toBeNull();
      });
      element(fixture).querySelector<HTMLButtonElement>('button.row')?.click();
    };

    it('shows no Drive card on a device that is not connected', () => {
      const { fixture } = setup();
      expect(element(fixture).textContent).not.toContain('From Google Drive');
    });

    it('checks and reviews a picked Drive backup exactly like a chosen file', async () => {
      const { fixture, prepare } = setup(account);
      await pickFromDrive(fixture);
      await vi.waitFor(() => {
        expect(fixture.componentInstance.state()).toBe('review');
      });
      fixture.detectChanges();
      expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ name: 'drive-backup.txt' }));
      expect(element(fixture).querySelector('.file-name')?.textContent).toContain('drive-backup.txt');
      expect(fixture.componentInstance.prepared()).toBe(prepared);
    });

    it('counts a Drive download as busy, so nothing else starts meanwhile', async () => {
      const { fixture, input, fetchBackup } = setup(account);
      await fixture.componentInstance.pickFile(input);
      fixture.detectChanges();
      expect(button(fixture, 'Export current data')?.disabled).toBe(false);
      let finish!: (file: File) => void;
      fetchBackup.mockReturnValue(
        new Promise<File>((resolve) => {
          finish = resolve;
        }),
      );
      await pickFromDrive(fixture);
      fixture.detectChanges();
      expect(fixture.componentInstance.busy()).toBe(true);
      expect(button(fixture, 'Choose backup')?.disabled).toBe(true);
      expect(button(fixture, 'Export current data')?.disabled).toBe(true);
      expect(button(fixture, 'Replace data')?.disabled).toBe(true);
      finish(new File(['{}'], 'drive-backup.txt'));
      await vi.waitFor(() => {
        expect(fixture.componentInstance.state()).toBe('review');
      });
    });

    it('lets a later choice supersede a Drive backup still being checked', async () => {
      const { fixture, input, prepare } = setup(account);
      let resolve!: (value: ValidatedBackup) => void;
      prepare.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      );
      const drive = fixture.componentInstance.selectFile(new File(['{}'], 'drive-backup.txt'));
      prepare.mockRejectedValueOnce(new BackupImportError('invalid-json', 'Invalid backup.'));
      await fixture.componentInstance.pickFile(input);
      resolve(prepared);
      await drive;
      expect(fixture.componentInstance.prepared()).toBeUndefined();
      expect(fixture.componentInstance.filename()).toBe('backup.txt');
      expect(fixture.componentInstance.error()).toBe('Invalid backup.');
    });
  });
});
