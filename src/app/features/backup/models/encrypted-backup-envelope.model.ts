import type { BackupEncryption } from './backup-encryption.model';
import type { BackupHeader } from './backup-header.model';

export type EncryptedBackupEnvelope = BackupHeader & { encrypted: true; encryption: BackupEncryption };
