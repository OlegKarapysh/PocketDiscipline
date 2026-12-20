import { Service } from '@angular/core';
import {
  ENCRYPTION_ALGORITHM,
  ENCRYPTION_ITERATIONS,
  ENCRYPTION_IV_BYTES,
  ENCRYPTION_KDF,
  ENCRYPTION_SALT_BYTES,
  ENCRYPTION_TAG_BYTES,
} from '../constants/backup-encryption.const';
import { MAX_BACKUP_BYTES } from '../constants/backup-import.const';
import { decodeBase64, encodeBase64 } from '../encoding/base64';
import type { BackupEncryption } from '../models/backup-encryption.model';
import { BackupExportError } from '../models/backup-export-error.model';
import type { BackupHeader } from '../models/backup-header.model';
import { BackupImportError } from '../models/backup-import-error.model';

/** Locks backup data with a passphrase and opens it again (specs/016-backup-encryption/contracts/encrypted-backup-file.md). */
@Service()
export class BackupEncryptionService {
  private readonly encoder = new TextEncoder();

  /**
   * Encrypts `JSON.stringify(data)` under a key derived from the passphrase, bound to the header.
   * Draws a fresh salt and IV every call. Rejects with BackupExportError `too-large`, before deriving a key,
   * when the finished file would exceed the import limit, and with `lock-failed` when Web Crypto refuses to
   * derive the key or encrypt. Keeps nothing after it resolves.
   */
  async encrypt(header: BackupHeader, data: unknown, passphrase: string): Promise<BackupEncryption> {
    const plaintext = this.encoder.encode(JSON.stringify(data));
    const salt = crypto.getRandomValues(new Uint8Array(ENCRYPTION_SALT_BYTES));
    const iv = crypto.getRandomValues(new Uint8Array(ENCRYPTION_IV_BYTES));
    const block = {
      algorithm: ENCRYPTION_ALGORITHM,
      kdf: ENCRYPTION_KDF,
      iterations: ENCRYPTION_ITERATIONS,
      salt: encodeBase64(salt),
      iv: encodeBase64(iv),
    };
    if (this.fileBytes(header, block, plaintext.length) > MAX_BACKUP_BYTES)
      throw new BackupExportError(
        'too-large',
        'This backup is too large to lock with a passphrase. Turn off Encrypt backups to make a plain one.',
      );
    let ciphertext: ArrayBuffer;
    try {
      const key = await this.deriveKey(passphrase, salt, block.iterations, 'encrypt');
      ciphertext = await crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv,
          additionalData: this.additionalData(header, block),
          tagLength: ENCRYPTION_TAG_BYTES * 8,
        },
        key,
        plaintext,
      );
    } catch {
      throw new BackupExportError('lock-failed', "Couldn't lock the backup. Try again, or turn off Encrypt backups.");
    }
    return { ...block, ciphertext: encodeBase64(new Uint8Array(ciphertext)) };
  }

  /**
   * Decrypts and parses a validated encryption block. Rejects with BackupImportError `wrong-passphrase`
   * when the passphrase is wrong or the file or its header was altered (AES-GCM cannot tell them apart),
   * and with `invalid-json` when the decrypted bytes are not UTF-8 JSON.
   */
  async decrypt(header: BackupHeader, encryption: BackupEncryption, passphrase: string): Promise<unknown> {
    let plaintext: ArrayBuffer;
    try {
      const key = await this.deriveKey(passphrase, decodeBase64(encryption.salt), encryption.iterations, 'decrypt');
      plaintext = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: decodeBase64(encryption.iv),
          additionalData: this.additionalData(header, encryption),
          tagLength: ENCRYPTION_TAG_BYTES * 8,
        },
        key,
        decodeBase64(encryption.ciphertext),
      );
    } catch {
      throw new BackupImportError(
        'wrong-passphrase',
        'Wrong passphrase, or the file is damaged. Check the passphrase and try again.',
      );
    }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
    } catch {
      throw new BackupImportError('invalid-json', 'This file is not valid backup JSON.');
    }
  }

  private async deriveKey(
    passphrase: string,
    salt: Uint8Array<ArrayBuffer>,
    iterations: number,
    usage: KeyUsage,
  ): Promise<CryptoKey> {
    const material = await crypto.subtle.importKey(
      'raw',
      this.encoder.encode(passphrase.normalize('NFC')),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage],
    );
  }

  // The contract fixes this order and these values exactly; a reader rebuilds the same bytes from the file.
  private additionalData(header: BackupHeader, block: Omit<BackupEncryption, 'ciphertext'>): Uint8Array<ArrayBuffer> {
    return this.encoder.encode(
      JSON.stringify([
        header.format,
        header.formatVersion,
        header.schemaVersion,
        header.appVersion,
        header.exportedAt,
        block.algorithm,
        block.kdf,
        block.iterations,
        block.salt,
        block.iv,
      ]),
    );
  }

  // The finished file as BackupExportService writes it; JSON's length does not depend on key order.
  private fileBytes(header: BackupHeader, block: Omit<BackupEncryption, 'ciphertext'>, plaintextBytes: number): number {
    const fixed = JSON.stringify({ ...header, encrypted: true, encryption: { ...block, ciphertext: '' } }, null, 2);
    return this.encoder.encode(fixed).length + 4 * Math.ceil((plaintextBytes + ENCRYPTION_TAG_BYTES) / 3);
  }
}
