import { outputToObservable } from '@angular/core/rxjs-interop';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { filter, firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from '../../../../database/db.service';
import { openEmptyDb } from '../../../../shared/testing/empty-db';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { FileSharingService } from '../../services/file-sharing.service';
import { BackupExportService } from '../../services/backup-export.service';
import { BackupPassphraseService } from '../../services/backup-passphrase.service';
import { BackupEncryptionSettingService } from '../../services/backup-encryption-setting.service';
import { BackupExportError } from '../../models/backup-export-error.model';
import type { BackupProtection } from '../../models/backup-protection.type';
import { userLoaded } from '../../testing/user-loaded';
import { BackupExportActions } from './backup-export-actions';

// The share, cancel, retry and failure flows are covered through BackupCard, which hosts this
// component; this spec covers what only its own inputs and output add.
describe('BackupExportActions', () => {
  let db: DbService;
  let fixture: ComponentFixture<BackupExportActions>;
  let sharing: {
    canShare: ReturnType<typeof vi.fn>;
    download: ReturnType<typeof vi.fn>;
    share: ReturnType<typeof vi.fn>;
  };
  let snackBar: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let forBackup: ReturnType<typeof vi.fn<() => Promise<BackupProtection | undefined>>>;
  let busy: boolean[];

  const buttons = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
  const primary = () => buttons()[0];
  const spinner = () => (fixture.nativeElement as HTMLElement).querySelector('mat-progress-spinner');
  const download = () => buttons()[1];
  const setInput = async (name: string, value: unknown) => {
    fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await fixture.whenStable();
  };
  // Waits for the component to say so, not for a set time: locking a backup is slow on purpose, and on a
  // busy machine it takes longer than the second vi.waitFor allows.
  const exportFinished = async () => {
    if (busy.at(-1) !== false) {
      await firstValueFrom(outputToObservable(fixture.componentInstance.busy).pipe(filter((value) => !value)));
    }
    fixture.detectChanges();
  };

  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 0, 4, 12));
    sharing = { canShare: vi.fn().mockReturnValue(false), download: vi.fn(), share: vi.fn() };
    snackBar = { show: vi.fn(), error: vi.fn() };
    forBackup = vi.fn(() => Promise.resolve<BackupProtection | undefined>({ encrypted: false }));
    TestBed.configureTestingModule({
      imports: [BackupExportActions],
      providers: [
        { provide: FileSharingService, useValue: sharing },
        { provide: SnackBarService, useValue: snackBar },
        { provide: BackupPassphraseService, useValue: { forBackup } },
      ],
    });
    db = await openEmptyDb();
    await db.users.put({ id: 1, name: 'Current', balance: 100, createdAt: 1, updatedAt: 1 });
    fixture = TestBed.createComponent(BackupExportActions);
    busy = [];
    fixture.componentInstance.busy.subscribe((value) => busy.push(value));
    fixture.detectChanges();
    await userLoaded();
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('labels the primary action "Export data" unless the host names it', async () => {
    expect(primary().textContent).toContain('Export data');

    await setInput('primaryLabel', 'Export current data');

    expect(primary().textContent).toContain('Export current data');
    expect(primary().textContent).not.toContain('Export data');
  });

  it('disables both actions while the host disables it', async () => {
    await setInput('disabled', true);

    expect(primary().disabled).toBe(true);
    expect(download().disabled).toBe(true);

    await setInput('disabled', false);

    expect(primary().disabled).toBe(false);
    expect(download().disabled).toBe(false);
  });

  it('tells the host it is busy for the length of an export', async () => {
    primary().click();
    expect(busy).toEqual([true]);

    await exportFinished();

    expect(busy).toEqual([true, false]);
    expect(sharing.download).toHaveBeenCalledWith(expect.any(File));
    expect((await db.users.get(1))?.lastExportedAt).toBe(Date.now());
  });

  it('tells the host it is no longer busy when the export fails', async () => {
    sharing.download.mockImplementation(() => {
      throw new Error('Blocked');
    });

    download().click();
    await exportFinished();

    expect(busy).toEqual([true, false]);
    expect(primary().disabled).toBe(false);
    expect((await db.users.get(1))?.lastExportedAt).toBeUndefined();
  });

  it('is busy again, with progress, while the held file is shared on the second tap', async () => {
    sharing.canShare.mockReturnValue(true);
    sharing.share.mockResolvedValueOnce('needs-tap').mockReturnValueOnce(new Promise(() => undefined));
    primary().click();
    await exportFinished();
    busy = [];

    primary().click();
    fixture.detectChanges();

    expect(busy).toEqual([true]);
    expect(primary().disabled).toBe(true);
    expect(download().disabled).toBe(true);
    expect(spinner()).not.toBeNull();
  });

  describe('with Encrypt backups on', () => {
    const protection: BackupProtection = { encrypted: true, passphrase: 'synthetic passphrase' };
    const lastExportedAt = async () => (await db.users.get(1))?.lastExportedAt;

    beforeEach(() => {
      forBackup.mockResolvedValue(protection);
    });

    it.each([
      ['Export data', () => primary()],
      ['Download', () => download()],
    ])('%s asks for the passphrase first and locks the file with it', async (_action, button) => {
      const createBackup = vi.spyOn(TestBed.inject(BackupExportService), 'createBackup');
      button().click();
      await exportFinished();
      expect(forBackup).toHaveBeenCalledTimes(1);
      expect(createBackup).toHaveBeenCalledWith(protection);
      expect(forBackup.mock.invocationCallOrder[0]).toBeLessThan(createBackup.mock.invocationCallOrder[0]);
      expect(sharing.download).toHaveBeenCalledWith(expect.any(File));
    });

    it.each([
      ['Export data', () => primary()],
      ['Download', () => download()],
    ])('%s does nothing when the passphrase dialog is cancelled', async (_action, button) => {
      forBackup.mockResolvedValue(undefined);
      const createBackup = vi.spyOn(TestBed.inject(BackupExportService), 'createBackup');
      button().click();
      await exportFinished();
      expect(createBackup).not.toHaveBeenCalled();
      expect(sharing.download).not.toHaveBeenCalled();
      expect(snackBar.show).not.toHaveBeenCalled();
      expect(snackBar.error).not.toHaveBeenCalled();
      expect(await lastExportedAt()).toBeUndefined();
      expect(primary().textContent).toContain('Export data');
    });

    it('shares the prepared encrypted file on the second tap without asking again', async () => {
      sharing.canShare.mockReturnValue(true);
      sharing.share.mockResolvedValueOnce('needs-tap').mockResolvedValueOnce('shared');
      primary().click();
      await exportFinished();
      expect(primary().textContent).toContain('Share');
      const prepared = sharing.share.mock.calls[0][0] as File;
      primary().click();
      await exportFinished();
      expect(forBackup).toHaveBeenCalledTimes(1);
      expect(sharing.share).toHaveBeenLastCalledWith(prepared);
      expect(JSON.parse(await prepared.text())).toMatchObject({ encrypted: true });
      expect(await lastExportedAt()).toBe(Date.now());
    });

    it('says the backup could not be locked when Web Crypto refuses', async () => {
      vi.spyOn(globalThis.crypto.subtle, 'deriveKey').mockRejectedValue(new DOMException('Refused', 'OperationError'));
      download().click();
      await exportFinished();
      expect(snackBar.show).toHaveBeenCalledWith("Couldn't lock the backup. Try again, or turn off Encrypt backups.");
      expect(snackBar.error).not.toHaveBeenCalled();
      expect(sharing.download).not.toHaveBeenCalled();
      expect(await lastExportedAt()).toBeUndefined();
    });

    it('does not blame encryption when reading the data fails', async () => {
      const failure = new Error('Transaction aborted');
      vi.spyOn(db, 'transaction').mockRejectedValue(failure);
      download().click();
      await exportFinished();
      expect(snackBar.error).toHaveBeenCalledWith(failure, "Couldn't prepare the backup.");
      expect(snackBar.show).not.toHaveBeenCalled();
      expect(sharing.download).not.toHaveBeenCalled();
    });

    it('says the backup is too large to lock and makes no file', async () => {
      const message =
        'This backup is too large to lock with a passphrase. Turn off Encrypt backups to make a plain one.';
      vi.spyOn(TestBed.inject(BackupExportService), 'createBackup').mockRejectedValue(
        new BackupExportError('too-large', message),
      );
      primary().click();
      await exportFinished();
      expect(snackBar.show).toHaveBeenCalledWith(message);
      expect(sharing.download).not.toHaveBeenCalled();
      expect(await lastExportedAt()).toBeUndefined();
    });

    it('is busy from the first tap, while the dialog is still open, but shows no progress yet', () => {
      forBackup.mockReturnValue(new Promise(() => undefined));
      primary().click();
      fixture.detectChanges();
      expect(busy).toEqual([true]);
      expect(primary().disabled).toBe(true);
      expect(download().disabled).toBe(true);
      expect(spinner()).toBeNull();
    });

    it('shows progress once the passphrase is given, while the file is prepared', async () => {
      vi.spyOn(TestBed.inject(BackupExportService), 'createBackup').mockReturnValue(new Promise(() => undefined));
      primary().click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(spinner()).not.toBeNull();
      });
      expect(primary().disabled).toBe(true);
    });
  });

  // A file held for a second tap leaves the card idle, so the toggle can change under it (FR-004).
  describe('when Encrypt backups changes while a file waits for a second tap', () => {
    const plain: BackupProtection = { encrypted: false };
    const locked: BackupProtection = { encrypted: true, passphrase: 'synthetic passphrase' };
    const isEncrypted = async (file: unknown) =>
      (JSON.parse(await (file as File).text()) as { encrypted: boolean }).encrypted;

    afterEach(() => {
      TestBed.inject(BackupEncryptionSettingService).setEnabled(false);
    });

    it.each([
      ['turned on', false, plain, locked],
      ['turned off', true, locked, plain],
    ])('drops the held file when %s and makes a new one on the next tap', async (_change, before, first, second) => {
      const setting = TestBed.inject(BackupEncryptionSettingService);
      setting.setEnabled(before);
      forBackup.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
      sharing.canShare.mockReturnValue(true);
      sharing.share.mockResolvedValueOnce('needs-tap').mockResolvedValueOnce('shared');
      primary().click();
      await exportFinished();
      expect(primary().textContent).toContain('Share');

      setting.setEnabled(!before);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(primary().textContent).toContain('Export data');
      expect(primary().textContent).not.toContain('Share');
      primary().click();
      await exportFinished();
      expect(forBackup).toHaveBeenCalledTimes(2);
      expect(await isEncrypted(sharing.share.mock.lastCall?.[0])).toBe(!before);
    });

    it('drops the held file before Download can save it', async () => {
      forBackup.mockResolvedValueOnce(plain).mockResolvedValueOnce(locked);
      sharing.canShare.mockReturnValue(true);
      sharing.share.mockResolvedValueOnce('needs-tap');
      primary().click();
      await exportFinished();

      TestBed.inject(BackupEncryptionSettingService).setEnabled(true);
      fixture.detectChanges();
      await fixture.whenStable();
      download().click();
      await exportFinished();

      expect(forBackup).toHaveBeenCalledTimes(2);
      expect(await isEncrypted(sharing.download.mock.lastCall?.[0])).toBe(true);
    });
  });
});
