import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import type { DriveConnection } from '../../models/drive-connection.model';
import { DriveError } from '../../models/drive-error.model';
import type { DriveErrorKind } from '../../models/drive-error-kind.type';
import type { DriveOperation } from '../../models/drive-operation.type';
import { DriveBackupService } from '../../services/drive-backup.service';
import { OnlineStatusService } from '../../services/online-status.service';
import { BackupEncryptionSettingService } from '../../services/backup-encryption-setting.service';
import { BackupExportError } from '../../models/backup-export-error.model';
import { DriveBackupActions } from './drive-backup-actions';

describe('DriveBackupActions', () => {
  const account: DriveConnection = { email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 };
  let fixture: ComponentFixture<DriveBackupActions>;
  let connection: ReturnType<typeof signal<DriveConnection | undefined>>;
  let activeOperation: ReturnType<typeof signal<DriveOperation | undefined>>;
  let passphrasePending: ReturnType<typeof signal<boolean>>;
  let online: ReturnType<typeof signal<boolean>>;
  let driveBackup: {
    connection: typeof connection;
    activeOperation: typeof activeOperation;
    passphrasePending: typeof passphrasePending;
    load: ReturnType<typeof vi.fn<() => Promise<void>>>;
    connect: ReturnType<typeof vi.fn<() => Promise<void>>>;
    backUp: ReturnType<typeof vi.fn<() => Promise<void>>>;
    disconnect: ReturnType<typeof vi.fn<() => Promise<{ revoked: boolean }>>>;
  };
  let snackBar: { show: ReturnType<typeof vi.fn> };
  let busy: boolean[];

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent.replace(/\s+/g, ' ');
  const button = (label: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
      candidate.textContent.includes(label),
    );
  const alert = () => element().querySelector('[role="alert"]')?.textContent.trim();
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const create = () => {
    fixture = TestBed.createComponent(DriveBackupActions);
    busy = [];
    fixture.componentInstance.busy.subscribe((value) => busy.push(value));
    fixture.detectChanges();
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

  beforeEach(() => {
    connection = signal<DriveConnection | undefined>(undefined);
    activeOperation = signal<DriveOperation | undefined>(undefined);
    passphrasePending = signal(false);
    online = signal(true);
    driveBackup = {
      connection,
      activeOperation,
      passphrasePending,
      load: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      connect: vi.fn<() => Promise<void>>().mockImplementation(() => {
        connection.set(account);
        return Promise.resolve();
      }),
      backUp: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      disconnect: vi.fn<() => Promise<{ revoked: boolean }>>().mockImplementation(() => {
        connection.set(undefined);
        return Promise.resolve({ revoked: true });
      }),
    };
    snackBar = { show: vi.fn() };
    TestBed.configureTestingModule({
      imports: [DriveBackupActions],
      providers: [
        provideRouter([]),
        { provide: DriveBackupService, useValue: driveBackup },
        { provide: OnlineStatusService, useValue: { online } },
        { provide: SnackBarService, useValue: snackBar },
      ],
    });
  });
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('whether uploads are encrypted', () => {
    const note = () =>
      Array.from(element().querySelectorAll('.note'))
        .map((item) => item.textContent.replace(/\s+/g, ' ').trim())
        .join(' | ');
    const setting = () => TestBed.inject(BackupEncryptionSettingService);

    it.each<[string, boolean, boolean, string]>([
      [
        'off, not connected',
        false,
        false,
        'Back up to a “PocketDiscipline Backups” folder in your Google Drive. The files there are not encrypted.',
      ],
      [
        'on, not connected',
        true,
        false,
        'Back up to a “PocketDiscipline Backups” folder in your Google Drive. Each backup is locked with a passphrase.',
      ],
      ['off, connected', false, true, 'Backups to Drive are not encrypted.'],
      ['on, connected', true, true, 'Backups to Drive are locked with a passphrase.'],
    ])('says so with encryption %s', (_case, encrypted, connected, expected) => {
      setting().setEnabled(encrypted);
      if (connected) connection.set(account);
      create();
      expect(note()).toBe(expected);
    });

    it('changes the line as soon as the setting changes', () => {
      connection.set(account);
      create();
      setting().setEnabled(true);
      fixture.detectChanges();
      expect(note()).toBe('Backups to Drive are locked with a passphrase.');
      setting().setEnabled(false);
      fixture.detectChanges();
      expect(note()).toBe('Backups to Drive are not encrypted.');
    });

    it.each([
      [
        'too large to lock',
        'too-large',
        'This backup is too large to lock with a passphrase. Turn off Encrypt backups to make a plain one.',
      ],
      ['impossible to lock', 'lock-failed', "Couldn't lock the backup. Try again, or turn off Encrypt backups."],
    ] as const)('says a backup %s is that, not that Drive failed', async (_case, code, message) => {
      connection.set(account);
      driveBackup.backUp.mockRejectedValue(new BackupExportError(code, message));
      create();
      button('Back up to Drive')?.click();
      await settle();
      expect(alert()).toBe(message);
      expect(snackBar.show).not.toHaveBeenCalled();
      expect(button('Back up to Drive')?.disabled).toBe(false);
    });

    it('shows no backup progress while the passphrase dialog is open, but keeps the actions locked', () => {
      connection.set(account);
      activeOperation.set('backup');
      passphrasePending.set(true);
      create();
      expect(element().querySelector('[role="status"]')).toBeNull();
      expect(text()).not.toContain('Backing up to Google Drive');
      expect(button('Back up to Drive')?.disabled).toBe(true);
      passphrasePending.set(false);
      fixture.detectChanges();
      expect(element().querySelector('[role="status"]')?.textContent).toContain('Backing up to Google Drive…');
    });
  });

  describe('not connected', () => {
    beforeEach(create);

    it('explains where backups go and offers to connect, without loading Google', () => {
      expect(text()).toContain('Back up to a “PocketDiscipline Backups” folder in your Google Drive.');
      expect(text()).toContain('The files there are not encrypted.');
      expect(button('Connect Google Drive')?.disabled).toBe(false);
      expect(button('Back up to Drive')).toBeUndefined();
      expect(driveBackup.load).not.toHaveBeenCalled();
    });

    it('connects from the tap, showing progress while Google answers', async () => {
      const granted = deferred<undefined>();
      driveBackup.connect.mockImplementation(async () => {
        await granted.promise;
        connection.set(account);
      });
      button('Connect Google Drive')?.click();
      expect(driveBackup.connect).toHaveBeenCalled();
      fixture.detectChanges();
      expect(element().querySelector('[role="status"]')?.textContent).toContain('Waiting for Google…');
      expect(button('Connect Google Drive')?.disabled).toBe(true);
      expect(busy).toEqual([true]);
      granted.resolve(undefined);
      await settle();
      expect(snackBar.show).toHaveBeenCalledWith('Google Drive connected.');
      expect(text()).toContain('Connected as ada@example.com');
      expect(busy).toEqual([true, false]);
    });

    it('stays quiet when the user closes Google’s window', async () => {
      driveBackup.connect.mockRejectedValue(new DriveError('cancelled'));
      button('Connect Google Drive')?.click();
      await settle();
      expect(snackBar.show).not.toHaveBeenCalled();
      expect(alert()).toBeUndefined();
      expect(button('Connect Google Drive')?.disabled).toBe(false);
    });

    it('asks for another tap when the browser blocks Google’s window, and connects from it', async () => {
      driveBackup.connect.mockRejectedValueOnce(new DriveError('blocked'));
      button('Connect Google Drive')?.click();
      await settle();
      expect(text()).toContain("Your browser blocked Google's window.");
      expect(busy).toEqual([true, false]);
      button('Continue with Google')?.click();
      await settle();
      expect(driveBackup.connect).toHaveBeenCalledTimes(2);
      expect(snackBar.show).toHaveBeenCalledWith('Google Drive connected.');
      expect(button('Continue with Google')).toBeUndefined();
    });

    it('says why when access was declined', async () => {
      driveBackup.connect.mockRejectedValue(new DriveError('denied'));
      button('Connect Google Drive')?.click();
      await settle();
      expect(alert()).toBe(
        'PocketDiscipline needs permission to keep its backups in your Drive. Connect again and allow it.',
      );
      expect(button('Connect Google Drive')?.disabled).toBe(false);
    });
  });

  describe('connected', () => {
    beforeEach(() => {
      connection.set(account);
      create();
    });

    it('shows the account and the Drive actions, and loads Google’s script ahead of a tap', () => {
      expect(text()).toContain('Connected as ada@example.com');
      expect(button('Back up to Drive')?.disabled).toBe(false);
      expect(button('Disconnect')?.disabled).toBe(false);
      expect(button('Connect Google Drive')).toBeUndefined();
      expect(driveBackup.load).toHaveBeenCalled();
    });

    it('links to the restore list', () => {
      const link = Array.from(element().querySelectorAll('a')).find((anchor) =>
        anchor.textContent.includes('Restore from Drive'),
      );
      expect(link?.getAttribute('href')).toBe('/settings/data-import');
    });

    it('backs up from the tap and confirms', async () => {
      const stored = deferred<undefined>();
      driveBackup.backUp.mockReturnValue(stored.promise);
      button('Back up to Drive')?.click();
      expect(driveBackup.backUp).toHaveBeenCalledTimes(1);
      fixture.detectChanges();
      expect(element().querySelector('[role="status"]')?.textContent).toContain('Backing up to Google Drive…');
      button('Back up to Drive')?.click();
      expect(driveBackup.backUp).toHaveBeenCalledTimes(1);
      stored.resolve(undefined);
      await settle();
      expect(snackBar.show).toHaveBeenCalledWith('Backed up to Google Drive.');
      expect(busy).toEqual([true, false]);
    });

    it('asks for another tap when the browser blocks the window during a backup, and backs up from it', async () => {
      driveBackup.backUp.mockRejectedValueOnce(new DriveError('blocked'));
      button('Back up to Drive')?.click();
      await settle();
      button('Continue with Google')?.click();
      await settle();
      expect(driveBackup.backUp).toHaveBeenCalledTimes(2);
      expect(snackBar.show).toHaveBeenCalledWith('Backed up to Google Drive.');
    });

    it.each<[DriveErrorKind, string]>([
      ['offline', "Couldn't reach Google Drive. Check your connection, or use Download instead."],
      ['access', 'Google needs you to confirm access again. Try again and allow access.'],
      ['full', 'Your Google Drive is full. Free up space, or use Download instead.'],
      ['busy', 'Google Drive is busy. Try again in a minute, or use Download instead.'],
      ['failed', "Couldn't back up to Google Drive. Try again, or use Download instead."],
    ])('names a %s failure in plain words and clears it on the next tap', async (kind, message) => {
      driveBackup.backUp.mockRejectedValueOnce(new DriveError(kind));
      button('Back up to Drive')?.click();
      await settle();
      expect(alert()).toBe(message);
      expect(snackBar.show).not.toHaveBeenCalled();
      button('Back up to Drive')?.click();
      fixture.detectChanges();
      expect(alert()).toBeUndefined();
    });

    it('reports a non-Drive failure as a failed backup', async () => {
      driveBackup.backUp.mockRejectedValue(new Error('IndexedDB read failed'));
      button('Back up to Drive')?.click();
      await settle();
      expect(alert()).toBe("Couldn't back up to Google Drive. Try again, or use Download instead.");
    });

    it.each([
      [true, 'Google Drive disconnected.'],
      [
        false,
        "Disconnected on this device. To remove the app's access fully, use your Google Account's third-party connections.",
      ],
    ])('disconnects and says whether Google withdrew access (%s)', async (revoked, message) => {
      const done = deferred<{ revoked: boolean }>();
      driveBackup.disconnect.mockImplementation(async () => {
        const result = await done.promise;
        connection.set(undefined);
        return result;
      });
      button('Disconnect')?.click();
      expect(driveBackup.disconnect).toHaveBeenCalled();
      fixture.detectChanges();
      expect(element().querySelector('[role="status"]')?.textContent).toContain('Disconnecting…');
      done.resolve({ revoked });
      await settle();
      expect(snackBar.show).toHaveBeenCalledWith(message);
      expect(button('Connect Google Drive')).toBeDefined();
      expect(busy).toEqual([true, false]);
    });

    it('disables the Drive actions offline and says why', () => {
      online.set(false);
      fixture.detectChanges();
      const restoreLink = Array.from(element().querySelectorAll('a')).find((anchor) =>
        anchor.textContent.includes('Restore from Drive'),
      );
      expect(button('Back up to Drive')?.disabled).toBe(true);
      expect(restoreLink?.getAttribute('aria-disabled')).toBe('true');
      expect(restoreLink?.getAttribute('href')).toBeNull();
      expect(restoreLink?.getAttribute('role')).toBe('link');
      expect(button('Disconnect')?.disabled).toBe(true);
      expect(text()).toContain('Connect to the internet to use Google Drive.');
      button('Back up to Drive')?.click();
      expect(driveBackup.backUp).not.toHaveBeenCalled();
    });

    it('waits until the device is online before preloading Google’s script', () => {
      fixture.destroy();
      driveBackup.load.mockClear();
      online.set(false);
      create();
      expect(driveBackup.load).not.toHaveBeenCalled();
      online.set(true);
      fixture.detectChanges();
      expect(driveBackup.load).toHaveBeenCalledTimes(1);
    });

    it('shows in-progress state and locks controls when mounted during an active backup', () => {
      fixture.destroy();
      activeOperation.set('backup');
      create();
      expect(element().querySelector('[role="status"]')?.textContent).toContain('Backing up to Google Drive…');
      expect(button('Back up to Drive')?.disabled).toBe(true);
      expect(busy).toEqual([true]);
      activeOperation.set(undefined);
      fixture.detectChanges();
      expect(button('Back up to Drive')?.disabled).toBe(false);
      expect(busy).toEqual([true, false]);
    });

    it('disables everything while the card is busy elsewhere', () => {
      fixture.componentRef.setInput('disabled', true);
      fixture.detectChanges();
      expect(Array.from(element().querySelectorAll('button')).every((candidate) => candidate.disabled)).toBe(true);
    });

    it('shows no toast once the card is gone', async () => {
      const stored = deferred<undefined>();
      driveBackup.backUp.mockReturnValue(stored.promise);
      button('Back up to Drive')?.click();
      fixture.destroy();
      stored.resolve(undefined);
      // A macrotask runs only after every promise callback the upload queued.
      await new Promise((resolve) => setTimeout(resolve));
      expect(snackBar.show).not.toHaveBeenCalled();
    });
  });
});
