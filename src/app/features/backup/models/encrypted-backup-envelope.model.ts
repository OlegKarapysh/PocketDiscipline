import type { BackupEncryption } from './backup-encryption.model';
import type { BackupHeader } from './backup-header.model';

/** An encrypted backup file: the header with `encrypted: true`, the encryption block and no `data`. */
export type EncryptedBackupEnvelope = BackupHeader & { encrypted: true; encryption: BackupEncryption };
