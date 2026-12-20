export const ENCRYPTION_ALGORITHM = 'AES-256-GCM' as const;
export const ENCRYPTION_KDF = 'PBKDF2-SHA-256' as const;

/** What this app writes; a reader refuses fewer as edited and more than the maximum as needing an update. */
export const ENCRYPTION_ITERATIONS = 600_000;
export const MAX_ENCRYPTION_ITERATIONS = 10_000_000;

export const ENCRYPTION_SALT_BYTES = 16;
export const ENCRYPTION_IV_BYTES = 12;
/** AES-GCM's authentication tag, which Web Crypto appends to the ciphertext. */
export const ENCRYPTION_TAG_BYTES = 16;

/** Code points after NFC normalisation. */
export const PASSPHRASE_MIN_LENGTH = 8;
export const PASSPHRASE_MAX_LENGTH = 256;

// A device setting outside Dexie, so backups never carry it and restores never change it.
export const BACKUP_ENCRYPTION_STORAGE_KEY = 'pocket-discipline.backup-encryption';
