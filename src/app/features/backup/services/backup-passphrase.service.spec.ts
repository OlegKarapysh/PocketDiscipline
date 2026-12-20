import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackupPassphraseDialog } from '../components/backup-passphrase-dialog/backup-passphrase-dialog';
import { BackupEncryptionSettingService } from './backup-encryption-setting.service';
import { BackupPassphraseService } from './backup-passphrase.service';

describe('BackupPassphraseService', () => {
  let open: ReturnType<typeof vi.fn>;
  let closedWith: string | undefined;

  beforeEach(() => {
    closedWith = undefined;
    open = vi.fn(() => ({ afterClosed: () => of(closedWith) }));
    TestBed.configureTestingModule({ providers: [{ provide: MatDialog, useValue: { open } }] });
  });
  afterEach(() => {
    localStorage.clear();
  });

  const service = () => TestBed.inject(BackupPassphraseService);
  const encryptionOn = () => {
    TestBed.inject(BackupEncryptionSettingService).setEnabled(true);
  };

  it('returns a plain backup at once and opens nothing while encryption is off', async () => {
    expect(await service().forBackup()).toEqual({ encrypted: false });
    expect(open).not.toHaveBeenCalled();
  });

  it('asks for a passphrase in the dialog while encryption is on', async () => {
    encryptionOn();
    closedWith = 'synthetic passphrase';
    expect(await service().forBackup()).toEqual({ encrypted: true, passphrase: 'synthetic passphrase' });
    expect(open).toHaveBeenCalledWith(BackupPassphraseDialog, expect.objectContaining({ width: 'min(400px, 100%)' }));
  });

  it('returns nothing when the dialog is cancelled', async () => {
    encryptionOn();
    expect(await service().forBackup()).toBeUndefined();
  });
});
