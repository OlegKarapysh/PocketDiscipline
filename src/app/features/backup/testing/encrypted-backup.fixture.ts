import type { BackupEnvelope } from '../models/backup-envelope.model';
import type { EncryptedBackupEnvelope } from '../models/encrypted-backup-envelope.model';
import {
  ENCRYPTION_ALGORITHM,
  ENCRYPTION_ITERATIONS,
  ENCRYPTION_IV_BYTES,
  ENCRYPTION_KDF,
  ENCRYPTION_SALT_BYTES,
} from '../constants/backup-encryption.const';
import { backupFixture } from './backup.fixture';

export interface EncryptedFixtureBytes {
  readonly salt?: Uint8Array<ArrayBuffer>;
  readonly iv?: Uint8Array<ArrayBuffer>;
  /** Encrypted instead of `JSON.stringify(envelope.data)`, for files whose plaintext is not a backup. */
  readonly plaintext?: Uint8Array<ArrayBuffer>;
}

/**
 * Writes an encrypted backup straight from specs/016-backup-encryption/contracts/encrypted-backup-file.md.
 * It deliberately does not use BackupEncryptionService, so tests check the app against the contract.
 * Runs in Vitest and in Playwright's Node; e2e's `importFile()` accepts the result unchanged.
 */
export async function encryptedBackupFixture(
  passphrase: string,
  envelope: BackupEnvelope = backupFixture(),
  bytes: EncryptedFixtureBytes = {},
): Promise<EncryptedBackupEnvelope> {
  const subtle = globalThis.crypto.subtle;
  const salt = bytes.salt ?? globalThis.crypto.getRandomValues(new Uint8Array(ENCRYPTION_SALT_BYTES));
  const iv = bytes.iv ?? globalThis.crypto.getRandomValues(new Uint8Array(ENCRYPTION_IV_BYTES));
  const encoder = new TextEncoder();
  const header = {
    format: envelope.format,
    formatVersion: envelope.formatVersion,
    schemaVersion: envelope.schemaVersion,
    appVersion: envelope.appVersion,
    exportedAt: envelope.exportedAt,
  };
  const encryption = {
    algorithm: ENCRYPTION_ALGORITHM,
    kdf: ENCRYPTION_KDF,
    iterations: ENCRYPTION_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
  };
  const material = await subtle.importKey('raw', encoder.encode(passphrase.normalize('NFC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const key = await subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: encryption.iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const additionalData = encoder.encode(
    JSON.stringify([
      header.format,
      header.formatVersion,
      header.schemaVersion,
      header.appVersion,
      header.exportedAt,
      encryption.algorithm,
      encryption.kdf,
      encryption.iterations,
      encryption.salt,
      encryption.iv,
    ]),
  );
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData, tagLength: 128 },
    key,
    bytes.plaintext ?? encoder.encode(JSON.stringify(envelope.data)),
  );
  return {
    ...header,
    encrypted: true,
    encryption: { ...encryption, ciphertext: toBase64(new Uint8Array(ciphertext)) },
  };
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
