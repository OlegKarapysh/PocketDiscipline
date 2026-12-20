import type { ENCRYPTION_ALGORITHM, ENCRYPTION_KDF } from '../constants/backup-encryption.const';

/** The `encryption` block of an encrypted backup (specs/016-backup-encryption/contracts/encrypted-backup-file.md). */
export interface BackupEncryption {
  algorithm: typeof ENCRYPTION_ALGORITHM;
  kdf: typeof ENCRYPTION_KDF;
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}
