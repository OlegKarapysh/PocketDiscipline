import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from '../../../../database/db.service';
import { openEmptyDb } from '../../../../shared/testing/empty-db';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import type { ShareOutcome } from '../../models/share-outcome.type';
import { BackupExportService } from '../../services/backup-export.service';
import { FileSharingService } from '../../services/file-sharing.service';
import { BackupCard } from './backup-card';
import { ClockService } from '../../../../core/services/clock.service';
import { UserService } from '../../../../core/services/user.service';
import type { User } from '../../../../core/models/user.model';
import { toDateKey } from '../../../../core/dates/date-key';
import type { DriveConnection } from '../../models/drive-connection.model';
import type { DriveOperation } from '../../models/drive-operation.type';
import { DriveBackupService } from '../../services/drive-backup.service';
import { BackupEncryptionSettingService } from '../../services/backup-encryption-setting.service';
import { userLoaded } from '../../testing/user-loaded';

describe('BackupCard', () => {
  let db: DbService;
  let fixture: ComponentFixture<BackupCard>;
  let sharing: {
    canShare: ReturnType<typeof vi.fn>;
    share: ReturnType<typeof vi.fn<(file: File) => Promise<ShareOutcome>>>;
    download: ReturnType<typeof vi.fn>;
  };
  let snackBar: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let today: ReturnType<typeof signal<string>>;
  let driveConnection: ReturnType<typeof signal<DriveConnection | undefined>>;
  let activeOperation: ReturnType<typeof signal<DriveOperation | undefined>>;
  let driveBackup: {
    connection: typeof driveConnection;
    activeOperation: typeof activeOperation;
    passphrasePending: ReturnType<typeof signal<boolean>>;
    load: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    backUp: ReturnType<typeof vi.fn<() => Promise<void>>>;
    disconnect: ReturnType<typeof vi.fn>;
  };
  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent.replace(/\s+/g, ' ');
  const buttons = () => Array.from(element().querySelectorAll<HTMLButtonElement>('app-backup-export-actions button'));
  const primary = () => buttons()[0];
  const download = () => buttons()[1];
  const settle = async () => {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(primary().disabled).toBe(false);
    });
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 0, 4, 12));
    sharing = {
      canShare: vi.fn().mockReturnValue(true),
      share: vi.fn<(file: File) => Promise<ShareOutcome>>().mockResolvedValue('shared'),
      download: vi.fn(),
    };
    snackBar = { show: vi.fn(), error: vi.fn() };
    today = signal('2026-01-04');
    driveConnection = signal<DriveConnection | undefined>(undefined);
    activeOperation = signal<DriveOperation | undefined>(undefined);
    driveBackup = {
      connection: driveConnection,
      activeOperation,
      passphrasePending: signal(false),
      load: vi.fn().mockResolvedValue(undefined),
      connect: vi.fn().mockResolvedValue(undefined),
      backUp: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      disconnect: vi.fn().mockResolvedValue({ revoked: true }),
    };
    TestBed.configureTestingModule({
      imports: [BackupCard],
      providers: [
        provideRouter([]),
        { provide: FileSharingService, useValue: sharing },
        { provide: DriveBackupService, useValue: driveBackup },
        { provide: SnackBarService, useValue: snackBar },
        { provide: ClockService, useValue: { today } },
      ],
    });
    db = await openEmptyDb();
    await db.users.put({ id: 1, name: 'Current', balance: 100, createdAt: 1, updatedAt: 1 });
    fixture = TestBed.createComponent(BackupCard);
    fixture.detectChanges();
    await userLoaded();
    await settle();
  });
  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'storage');
  });

  it('links to the restore page and says where a backup can come from', () => {
    const restore = () =>
      Array.from(element().querySelectorAll('a')).find((link) => link.textContent.includes('Restore a backup'));

    expect(restore()?.getAttribute('href')).toBe('/settings/data-import');
    expect(restore()?.textContent).not.toContain('Google Drive');

    driveConnection.set({ email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 });
    fixture.detectChanges();
    expect(restore()?.textContent).toContain('From a file or Google Drive');
  });
  it('shares the backup and returns to Export data', async () => {
    primary().click();
    await settle();
    expect(sharing.share).toHaveBeenCalledWith(expect.any(File));
    expect(snackBar.show).toHaveBeenCalledWith('Backup shared.');
    expect(primary().textContent).toContain('Export data');
    expect((await db.users.get(1))?.lastExportedAt).toBe(Date.now());
  });
  it('silently cancels without downloading', async () => {
    sharing.share.mockResolvedValue('cancelled');
    primary().click();
    await settle();
    expect(snackBar.show).not.toHaveBeenCalled();
    expect(sharing.download).not.toHaveBeenCalled();
    expect(primary().textContent).toContain('Export data');
    expect((await db.users.get(1))?.lastExportedAt).toBeUndefined();
  });
  it('offers a fresh tap and shares the same prepared file', async () => {
    sharing.share.mockResolvedValueOnce('needs-tap');
    primary().click();
    await settle();
    expect(text()).toContain('Your backup is ready to share.');
    expect(primary().textContent).toContain('Share');
    const file = sharing.share.mock.calls[0][0];
    primary().click();
    await settle();
    expect(sharing.share.mock.calls[1][0]).toBe(file);
    expect(snackBar.show).toHaveBeenCalledWith('Backup shared.');
  });
  it('does not loop when the second tap is also refused', async () => {
    sharing.share.mockResolvedValue('needs-tap');
    primary().click();
    await settle();
    primary().click();
    await settle();
    expect(primary().textContent).toContain('Export data');
    expect(snackBar.show).toHaveBeenCalledWith("Couldn't share the backup. Use Download instead.");
    expect(sharing.download).not.toHaveBeenCalled();
    expect((await db.users.get(1))?.lastExportedAt).toBeUndefined();
  });
  it('reports other share failures', async () => {
    sharing.share.mockRejectedValue(new Error('Failed'));
    primary().click();
    await settle();
    expect(snackBar.show).toHaveBeenCalledWith("Couldn't share the backup. Use Download instead.");
    expect(primary().textContent).toContain('Export data');
  });
  it('downloads when file sharing is unsupported', async () => {
    sharing.canShare.mockReturnValue(false);
    primary().click();
    await settle();
    expect(sharing.share).not.toHaveBeenCalled();
    expect(sharing.download).toHaveBeenCalledWith(expect.any(File));
    expect(snackBar.show).toHaveBeenCalledWith('Backup saved.');
    expect((await db.users.get(1))?.lastExportedAt).toBe(Date.now());
  });
  it('allows explicit download even when sharing is supported', async () => {
    download().click();
    await settle();
    expect(sharing.share).not.toHaveBeenCalled();
    expect(sharing.download).toHaveBeenCalledWith(expect.any(File));
  });
  it('downloads the prepared file in ready state', async () => {
    sharing.share.mockResolvedValue('needs-tap');
    primary().click();
    await settle();
    const file = sharing.share.mock.calls[0][0];
    download().click();
    await settle();
    expect(sharing.download).toHaveBeenCalledWith(file);
    expect(primary().textContent).toContain('Export data');
  });
  it('disables both actions and ignores a second export while preparing', async () => {
    let finish!: (file: File) => void;
    const file = new File(['{}'], 'backup.txt');
    const create = vi.spyOn(TestBed.inject(BackupExportService), 'createBackup').mockReturnValue(
      new Promise<File>((resolve) => {
        finish = resolve;
      }),
    );
    primary().click();
    fixture.detectChanges();
    expect(buttons().every((button) => button.disabled)).toBe(true);
    expect(element().querySelector('[aria-busy="true"]')).not.toBeNull();
    primary().click();
    download().click();
    await vi.waitFor(() => {
      expect(create).toHaveBeenCalled();
    });
    await fixture.whenStable();
    expect(create).toHaveBeenCalledTimes(1);
    finish(file);
    await settle();
  });
  it('reports a failed database read', async () => {
    await db.delete();
    primary().click();
    await settle();
    expect(snackBar.error).toHaveBeenCalledWith(expect.anything(), "Couldn't prepare the backup.");
    expect(sharing.share).not.toHaveBeenCalled();
    expect(sharing.download).not.toHaveBeenCalled();
  });
  it('reports a download failure without recording the backup', async () => {
    sharing.download.mockImplementation(() => {
      throw new Error('Download blocked');
    });
    download().click();
    await settle();
    expect(snackBar.error).toHaveBeenCalledWith(expect.any(Error), "Couldn't download the backup.");
    expect((await db.users.get(1))?.lastExportedAt).toBeUndefined();
  });
  it('clears the prepared backup if user data changes while waiting to share', async () => {
    sharing.share.mockResolvedValueOnce('needs-tap');
    primary().click();
    await settle();
    expect(primary().textContent).toContain('Share');
    await db.users.update(1, { balance: 250 });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(primary().textContent).toContain('Export data');
    });
  });

  it.each([
    [undefined, 'Never'],
    [Number.NaN, 'Never'],
    [new Date(2026, 0, 4, 0, 1).getTime(), 'today'],
    [new Date(2026, 0, 3, 23, 59).getTime(), 'yesterday'],
    [new Date(2026, 0, 1, 12).getTime(), '3 days ago'],
    [new Date(2026, 0, 5, 12).getTime(), 'today'],
    [new Date(1970, 0, 1, 12).getTime(), '20457 days ago'],
  ])('shows the calendar age for %s as %s', async (lastExportedAt, wording) => {
    if (lastExportedAt !== undefined) await db.users.update(1, { lastExportedAt });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain(`Last backup: ${wording}`);
    });
  });

  it('treats epoch 0 as a valid timestamp rather than Never', async () => {
    today.set(toDateKey(new Date(0)));
    await db.users.update(1, { lastExportedAt: 0 });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain('Last backup: today');
    });
  });

  it('leaves the age blank until the user stream emits', () => {
    fixture.destroy();
    TestBed.resetTestingModule();
    const user$ = new Subject<User>();
    TestBed.configureTestingModule({
      imports: [BackupCard],
      providers: [
        provideRouter([]),
        { provide: UserService, useValue: { user$ } },
        { provide: SnackBarService, useValue: snackBar },
        { provide: ClockService, useValue: { today } },
      ],
    });
    fixture = TestBed.createComponent(BackupCard);
    fixture.detectChanges();
    expect(text()).not.toContain('Last backup:');
    user$.next({ id: 1, name: 'Current', balance: 0, createdAt: 1, updatedAt: 1 });
    fixture.detectChanges();
    expect(text()).toContain('Last backup: Never');
  });

  it('updates the age live after download and when the calendar day changes', async () => {
    download().click();
    await settle();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain('Last backup: today');
    });
    today.set('2026-01-05');
    fixture.detectChanges();
    expect(text()).toContain('Last backup: yesterday');
  });

  describe('with Google Drive', () => {
    const driveButton = (label: string) =>
      Array.from(element().querySelectorAll<HTMLButtonElement>('app-drive-backup-actions button')).find((button) =>
        button.textContent.includes(label),
      );
    const reopen = async () => {
      driveConnection.set({ email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 });
      fixture.destroy();
      fixture = TestBed.createComponent(BackupCard);
      fixture.detectChanges();
      await userLoaded();
      await settle();
    };

    it('places the Drive actions under their own heading', async () => {
      await reopen();
      expect(element().querySelector('h3')?.textContent).toContain('Google Drive');
      expect(driveButton('Back up to Drive')?.disabled).toBe(false);
    });

    it('disables the export actions while a Drive backup runs', async () => {
      await reopen();
      let finish!: () => void;
      driveBackup.backUp.mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      driveButton('Back up to Drive')?.click();
      fixture.detectChanges();
      expect(buttons().every((button) => button.disabled)).toBe(true);
      primary().click();
      expect(sharing.share).not.toHaveBeenCalled();
      finish();
      await settle();
      expect(buttons().every((button) => button.disabled)).toBe(false);
    });

    it('disables the Drive actions while an export is prepared', async () => {
      await reopen();
      let finish!: (file: File) => void;
      vi.spyOn(TestBed.inject(BackupExportService), 'createBackup').mockReturnValue(
        new Promise<File>((resolve) => {
          finish = resolve;
        }),
      );
      primary().click();
      fixture.detectChanges();
      expect(driveButton('Back up to Drive')?.disabled).toBe(true);
      expect(driveButton('Disconnect')?.disabled).toBe(true);
      driveButton('Back up to Drive')?.click();
      expect(driveBackup.backUp).not.toHaveBeenCalled();
      finish(new File(['{}'], 'backup.txt'));
      await settle();
      expect(driveButton('Back up to Drive')?.disabled).toBe(false);
    });

    it('shows Last backup as today once a Drive backup is recorded', async () => {
      await reopen();
      vi.setSystemTime(new Date(2026, 0, 4, 12));
      driveBackup.backUp.mockImplementation(() => TestBed.inject(BackupExportService).recordExport());
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text()).toContain('Last backup: Never');
      });
      driveButton('Back up to Drive')?.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text()).toContain('Last backup: today');
      });
    });

    it('keeps export disabled if a ready backup resets while a Drive backup is still running', async () => {
      await reopen();
      sharing.share.mockResolvedValueOnce('needs-tap');
      primary().click();
      await settle();
      expect(primary().textContent).toContain('Share');

      let finish!: () => void;
      driveBackup.backUp.mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      driveButton('Back up to Drive')?.click();
      fixture.detectChanges();
      expect(buttons().every((button) => button.disabled)).toBe(true);

      await db.users.update(1, { balance: 250 });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(primary().textContent).toContain('Export data');
      });
      expect(buttons().every((button) => button.disabled)).toBe(true);

      finish();
      await settle();
      expect(buttons().every((button) => button.disabled)).toBe(false);
    });

    it('keeps export disabled when reopening the card while a Drive backup is in flight', () => {
      activeOperation.set('backup');
      driveConnection.set({ email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 });
      fixture.destroy();
      fixture = TestBed.createComponent(BackupCard);
      fixture.detectChanges();
      expect(buttons().every((button) => button.disabled)).toBe(true);

      activeOperation.set(undefined);
      fixture.detectChanges();
      expect(buttons().every((button) => button.disabled)).toBe(false);
    });
  });

  describe('Encrypt backups', () => {
    const toggle = () => element().querySelector<HTMLButtonElement>('mat-slide-toggle button[role="switch"]')!;
    const setting = () => TestBed.inject(BackupEncryptionSettingService);
    const note = () => element().querySelector('.note')?.textContent.replace(/\s+/g, ' ').trim();
    const explanation = () =>
      element().querySelector('.encryption-explanation')?.textContent.replace(/\s+/g, ' ').trim();

    it('is labelled, off by default, and says the file is not encrypted', () => {
      expect(element().querySelector('mat-slide-toggle')?.textContent).toContain('Encrypt backups');
      expect(toggle().getAttribute('aria-checked')).toBe('false');
      expect(note()).toBe('Saves all your data to one file you can keep elsewhere. The file is not encrypted.');
      expect(explanation()).toBeUndefined();
    });

    it('turns the setting on and off, changing the note and the explanation without a reload', async () => {
      toggle().click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(setting().enabled()).toBe(true);
      expect(toggle().getAttribute('aria-checked')).toBe('true');
      expect(note()).toBe(
        'Saves all your data to one file you can keep elsewhere. Each backup is locked with a passphrase you type when you make it.',
      );
      expect(explanation()).toBe(
        'Keep the passphrase safe, for example in a password manager. If you forget it, nobody can open that backup, not even this app. The file still shows when it was made and by which app version. Data on this device is not encrypted, and the passphrase is never stored or sent anywhere.',
      );
      toggle().click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(setting().enabled()).toBe(false);
      expect(note()).toContain('The file is not encrypted.');
      expect(explanation()).toBeUndefined();
    });

    it('reflects a setting changed elsewhere', () => {
      setting().setEnabled(true);
      fixture.detectChanges();
      expect(toggle().getAttribute('aria-checked')).toBe('true');
      expect(explanation()).toContain('nobody can open that backup');
    });

    it('cannot change while an export is being prepared', async () => {
      let finish!: (file: File) => void;
      vi.spyOn(TestBed.inject(BackupExportService), 'createBackup').mockReturnValue(
        new Promise<File>((resolve) => {
          finish = resolve;
        }),
      );
      primary().click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(toggle().disabled).toBe(true);
      });
      finish(new File(['{}'], 'backup.txt'));
      await settle();
      expect(toggle().disabled).toBe(false);
    });

    it('cannot change while a Drive backup runs', async () => {
      driveConnection.set({ email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 });
      fixture.detectChanges();
      let finish!: () => void;
      driveBackup.backUp.mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      Array.from(element().querySelectorAll<HTMLButtonElement>('app-drive-backup-actions button'))
        .find((button) => button.textContent.includes('Back up to Drive'))
        ?.click();
      fixture.detectChanges();
      expect(toggle().disabled).toBe(true);
      finish();
      await settle();
      expect(toggle().disabled).toBe(false);
    });
  });

  describe('whether the browser keeps the data', () => {
    let storage: { persisted: ReturnType<typeof vi.fn>; persist: ReturnType<typeof vi.fn> };
    const keepButton = () =>
      Array.from(element().querySelectorAll('button')).find((button) => button.textContent.includes('Keep my data'));
    const open = async (persisted: boolean | Promise<boolean>) => {
      storage = { persisted: vi.fn(() => Promise.resolve(persisted)), persist: vi.fn() };
      Object.defineProperty(navigator, 'storage', { configurable: true, value: storage });
      fixture.destroy();
      fixture = TestBed.createComponent(BackupCard);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('says the data is kept when it is', async () => {
      await open(true);
      expect(text()).toContain("Your browser keeps this data and won't clear it to free up space.");
      expect(keepButton()).toBeUndefined();
    });

    it('explains the risk and offers to ask when the data is not kept', async () => {
      await open(false);
      expect(text()).toContain('Your browser may clear this data');
      expect(text()).toContain('Installing the app or exporting regularly protects it.');
      expect(keepButton()?.disabled).toBe(false);
    });

    it('asks only on tap and shows the data as kept once the browser agrees', async () => {
      await open(false);
      expect(storage.persist).not.toHaveBeenCalled();
      storage.persist.mockResolvedValue(true);

      keepButton()?.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text()).toContain('Your browser keeps this data');
      });

      expect(storage.persist).toHaveBeenCalled();
      expect(keepButton()).toBeUndefined();
    });

    it('keeps the offer and says so when the browser declines', async () => {
      await open(false);
      storage.persist.mockResolvedValue(false);

      keepButton()?.click();
      await vi.waitFor(() => {
        expect(snackBar.show).toHaveBeenCalledWith("Your browser didn't agree. Export regularly to keep a copy.");
      });
      fixture.detectChanges();

      expect(text()).toContain('Your browser may clear this data');
      expect(keepButton()?.disabled).toBe(false);
    });

    it('ignores a second tap while the browser is still deciding', async () => {
      await open(false);
      storage.persist.mockReturnValue(new Promise<boolean>(() => undefined));

      keepButton()?.click();
      fixture.detectChanges();
      expect(keepButton()?.disabled).toBe(true);
      keepButton()?.click();

      expect(storage.persist).toHaveBeenCalledTimes(1);
    });

    it('says nothing about it where the browser cannot tell', async () => {
      await open(Promise.reject(new DOMException('Denied', 'SecurityError')));
      expect(text()).not.toContain('Your browser');
      expect(keepButton()).toBeUndefined();
      expect(text()).toContain('Saves all your data to one file');
    });

    it('says nothing about it until the browser has answered', async () => {
      await open(new Promise<boolean>(() => undefined));
      expect(text()).not.toContain('Your browser');
      expect(keepButton()).toBeUndefined();
    });
  });
});
