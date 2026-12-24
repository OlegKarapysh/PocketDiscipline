import { Service, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { BackupPassphraseDialog } from '../components/backup-passphrase-dialog/backup-passphrase-dialog';
import type { BackupProtection } from '../models/backup-protection.type';
import { BackupEncryptionSettingService } from './backup-encryption-setting.service';

@Service()
export class BackupPassphraseService {
  private readonly dialog = inject(MatDialog);
  private readonly setting = inject(BackupEncryptionSettingService);

  async forBackup(): Promise<BackupProtection | undefined> {
    if (!this.setting.enabled()) return { encrypted: false };
    const passphrase = await firstValueFrom(
      this.dialog
        .open<BackupPassphraseDialog, undefined, string>(BackupPassphraseDialog, { width: 'min(400px, 100%)' })
        .afterClosed(),
      { defaultValue: undefined },
    );
    return passphrase === undefined ? undefined : { encrypted: true, passphrase };
  }
}
