import { DOCUMENT } from '@angular/common';
import { Service, inject, signal } from '@angular/core';
import { BACKUP_ENCRYPTION_STORAGE_KEY } from '../constants/backup-encryption.const';

const ON = 'on';

@Service()
export class BackupEncryptionSettingService {
  private readonly document = inject(DOCUMENT);
  private readonly value = signal(this.read());

  /** Whether backups this device writes are encrypted. A device setting: never exported or restored. */
  readonly enabled = this.value.asReadonly();

  /** Turns encryption on or off for this device; while storage is unavailable it lasts for the session. */
  setEnabled(on: boolean): void {
    try {
      if (on) this.storage()?.setItem(BACKUP_ENCRYPTION_STORAGE_KEY, ON);
      else this.storage()?.removeItem(BACKUP_ENCRYPTION_STORAGE_KEY);
    } catch {
      // Restricted or full storage keeps the setting for the current session.
    }
    this.value.set(on);
  }

  private storage(): Storage | undefined {
    try {
      return (this.document.defaultView ?? window).localStorage;
    } catch {
      return undefined;
    }
  }

  // Anything but "on" means off, and is removed so it cannot linger.
  private read(): boolean {
    const storage = this.storage();
    let raw: string | null;
    try {
      raw = storage?.getItem(BACKUP_ENCRYPTION_STORAGE_KEY) ?? null;
    } catch {
      return false;
    }
    if (raw === ON) return true;
    if (raw !== null)
      try {
        storage?.removeItem(BACKUP_ENCRYPTION_STORAGE_KEY);
      } catch {
        // Ignore cleanup failures when storage is restricted.
      }
    return false;
  }
}
