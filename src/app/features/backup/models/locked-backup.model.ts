import type { BackupEncryption } from './backup-encryption.model';
import type { BackupHeader } from './backup-header.model';

/** An encrypted backup whose header and encryption block passed every check, awaiting its passphrase. */
export interface LockedBackup {
  readonly locked: true;
  readonly header: BackupHeader;
  readonly encryption: BackupEncryption;
}
