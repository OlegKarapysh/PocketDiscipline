import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_FORMAT } from '../constants/backup-format.const';
import { MAX_BACKUP_BYTES } from '../constants/backup-import.const';
import { ENCRYPTION_ALGORITHM, ENCRYPTION_ITERATIONS, ENCRYPTION_KDF } from '../constants/backup-encryption.const';
import { BackupExportError } from '../models/backup-export-error.model';
import { BackupImportError } from '../models/backup-import-error.model';
import type { BackupEncryption } from '../models/backup-encryption.model';
import type { BackupHeader } from '../models/backup-header.model';
import { encryptedBackupFixture } from '../testing/encrypted-backup.fixture';
import { BackupEncryptionService } from './backup-encryption.service';

// The known-answer vector of specs/016-backup-encryption/contracts/encrypted-backup-file.md.
const VECTOR = {
  passphrase: 'Мій пароль ї 2026',
  header: {
    format: BACKUP_FORMAT,
    formatVersion: 1,
    schemaVersion: 11,
    appVersion: '0.0.0',
    exportedAt: '2026-12-19T10:00:00.000Z',
  } satisfies BackupHeader,
  salt: Uint8Array.from({ length: 16 }, (_, index) => index),
  iv: Uint8Array.from({ length: 12 }, (_, index) => 0xa0 + index),
  encryption: {
    algorithm: ENCRYPTION_ALGORITHM,
    kdf: ENCRYPTION_KDF,
    iterations: 600000,
    salt: 'AAECAwQFBgcICQoLDA0ODw==',
    iv: 'oKGio6Slpqeoqaqr',
    ciphertext: 'T67YKtWI+GkcXH8ueBRpvv/Dn00z0ByfKgELWgeKO09aNRVQ',
  } satisfies BackupEncryption,
  data: { users: [{ id: 1 }] },
};

describe('BackupEncryptionService', () => {
  let service: BackupEncryptionService;

  beforeEach(() => {
    service = TestBed.inject(BackupEncryptionService);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs on the real Web Crypto: a backup it locks opens again with the same passphrase', async () => {
    expect(globalThis.crypto.subtle).toBeDefined();
    const encryption = await service.encrypt(VECTOR.header, VECTOR.data, 'correct horse battery');
    expect(await service.decrypt(VECTOR.header, encryption, 'correct horse battery')).toEqual(VECTOR.data);
  });

  describe('known-answer vector', () => {
    it('decrypts the contract vector', async () => {
      expect(await service.decrypt(VECTOR.header, VECTOR.encryption, VECTOR.passphrase)).toEqual(VECTOR.data);
    });

    it('reproduces the contract ciphertext from its salt and IV', async () => {
      vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((array) => {
        const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
        bytes.set(bytes.length === VECTOR.salt.length ? VECTOR.salt : VECTOR.iv);
        return array;
      });
      expect(await service.encrypt(VECTOR.header, VECTOR.data, VECTOR.passphrase)).toEqual(VECTOR.encryption);
    });

    it('opens with the NFD spelling of the passphrase', async () => {
      const nfd = VECTOR.passphrase.normalize('NFD');
      expect(nfd).not.toBe(VECTOR.passphrase);
      expect(await service.decrypt(VECTOR.header, VECTOR.encryption, nfd)).toEqual(VECTOR.data);
    });
  });

  it('uses the passphrase as typed: surrounding spaces make a different passphrase', async () => {
    await expect(service.decrypt(VECTOR.header, VECTOR.encryption, ` ${VECTOR.passphrase} `)).rejects.toMatchObject({
      code: 'wrong-passphrase',
    });
  });

  describe('wrong or altered input', () => {
    it('refuses a wrong passphrase', async () => {
      await expect(service.decrypt(VECTOR.header, VECTOR.encryption, 'not the passphrase')).rejects.toEqual(
        expect.objectContaining({ code: 'wrong-passphrase' }),
      );
    });

    it('refuses a ciphertext with one flipped byte', async () => {
      const bytes = Uint8Array.from(atob(VECTOR.encryption.ciphertext), (char) => char.charCodeAt(0));
      bytes[3] ^= 1;
      const ciphertext = btoa(String.fromCharCode(...bytes));
      await expect(
        service.decrypt(VECTOR.header, { ...VECTOR.encryption, ciphertext }, VECTOR.passphrase),
      ).rejects.toMatchObject({ code: 'wrong-passphrase' });
    });

    it.each<[string, Partial<BackupHeader>]>([
      ['schemaVersion', { schemaVersion: 10 }],
      ['appVersion', { appVersion: '0.0.1' }],
      ['exportedAt', { exportedAt: '2026-12-19T10:00:00.001Z' }],
    ])('refuses an edited header field %s', async (_field, change) => {
      await expect(
        service.decrypt({ ...VECTOR.header, ...change }, VECTOR.encryption, VECTOR.passphrase),
      ).rejects.toBeInstanceOf(BackupImportError);
      await expect(
        service.decrypt({ ...VECTOR.header, ...change }, VECTOR.encryption, VECTOR.passphrase),
      ).rejects.toMatchObject({ code: 'wrong-passphrase' });
    });

    it.each<[string, Partial<BackupEncryption>]>([
      ['iterations', { iterations: 600001 }],
      ['salt', { salt: 'AAECAwQFBgcICQoLDA0OEA==' }],
      ['iv', { iv: 'oKGio6Slpqeoqaqs' }],
    ])('refuses an edited key parameter %s', async (_field, change) => {
      await expect(
        service.decrypt(VECTOR.header, { ...VECTOR.encryption, ...change }, VECTOR.passphrase),
      ).rejects.toMatchObject({ code: 'wrong-passphrase' });
    });
  });

  it('draws a fresh salt and IV for every backup', async () => {
    const first = await service.encrypt(VECTOR.header, VECTOR.data, VECTOR.passphrase);
    const second = await service.encrypt(VECTOR.header, VECTOR.data, VECTOR.passphrase);
    expect(second.salt).not.toBe(first.salt);
    expect(second.iv).not.toBe(first.iv);
    expect(second.ciphertext).not.toBe(first.ciphertext);
  });

  it.each([
    ['not UTF-8', Uint8Array.from([0x7b, 0xff, 0x7d])],
    ['not JSON', new TextEncoder().encode('{"users":')],
  ])('reports plaintext that is %s as invalid JSON', async (_case, plaintext) => {
    const file = await encryptedBackupFixture(VECTOR.passphrase, undefined, { plaintext });
    await expect(service.decrypt(file, file.encryption, VECTOR.passphrase)).rejects.toMatchObject({
      code: 'invalid-json',
    });
  });

  describe('size limit', () => {
    // Pads appVersion so the fixed text leaves a multiple of four characters for the base64 ciphertext,
    // which makes a file of exactly MAX_BACKUP_BYTES reachable.
    function sizedHeader(): { header: BackupHeader; plaintextBytes: number } {
      for (let pad = 0; pad < 4; pad++) {
        const header = { ...VECTOR.header, appVersion: `0.0.0${'0'.repeat(pad)}` };
        const fixed = JSON.stringify(
          { ...header, encrypted: true, encryption: { ...VECTOR.encryption, ciphertext: '' } },
          null,
          2,
        ).length;
        const room = MAX_BACKUP_BYTES - fixed;
        if (room % 4 === 0) return { header, plaintextBytes: (room / 4) * 3 - 16 };
      }
      throw new Error('unreachable');
    }
    // JSON.stringify({ x: ['…'] }) adds 10 characters around the string.
    const dataOf = (plaintextBytes: number) => ({ x: ['a'.repeat(plaintextBytes - 10)] });

    it('locks a backup whose file comes to exactly the import limit', async () => {
      const { header, plaintextBytes } = sizedHeader();
      const encryption = await service.encrypt(header, dataOf(plaintextBytes), VECTOR.passphrase);
      const text = JSON.stringify({ ...header, encrypted: true, encryption }, null, 2);
      expect(new TextEncoder().encode(text).length).toBe(MAX_BACKUP_BYTES);
    });

    it('refuses one byte more before deriving a key', async () => {
      const { header, plaintextBytes } = sizedHeader();
      const deriveKey = vi.spyOn(globalThis.crypto.subtle, 'deriveKey');
      const result = service.encrypt(header, dataOf(plaintextBytes + 1), VECTOR.passphrase);
      await expect(result).rejects.toBeInstanceOf(BackupExportError);
      await expect(result).rejects.toMatchObject({ code: 'too-large' });
      expect(deriveKey).not.toHaveBeenCalled();
    });
  });

  it('says the backup could not be locked when Web Crypto refuses', async () => {
    vi.spyOn(globalThis.crypto.subtle, 'deriveKey').mockRejectedValue(new DOMException('Refused', 'OperationError'));
    const result = service.encrypt(VECTOR.header, { users: [] }, VECTOR.passphrase);
    await expect(result).rejects.toBeInstanceOf(BackupExportError);
    await expect(result).rejects.toMatchObject({
      code: 'lock-failed',
      message: "Couldn't lock the backup. Try again, or turn off Encrypt backups.",
    });
  });

  it('never puts the passphrase or the plaintext in an error message', async () => {
    const secret = 'Secret plaintext title';
    const messages: string[] = [];
    const encryption = await service.encrypt(VECTOR.header, { notes: [secret] }, VECTOR.passphrase);
    await service.decrypt(VECTOR.header, encryption, `${VECTOR.passphrase}!`).catch((error: unknown) => {
      messages.push(String(error), (error as Error).message);
    });
    await service
      .encrypt(VECTOR.header, { notes: [secret.repeat(MAX_BACKUP_BYTES / secret.length)] }, VECTOR.passphrase)
      .catch((error: unknown) => {
        messages.push(String(error), (error as Error).message);
      });
    expect(messages).toHaveLength(4);
    for (const message of messages) {
      expect(message).not.toContain(VECTOR.passphrase);
      expect(message).not.toContain(secret);
    }
  });

  it('writes the iterations this app uses', async () => {
    expect((await service.encrypt(VECTOR.header, VECTOR.data, VECTOR.passphrase)).iterations).toBe(
      ENCRYPTION_ITERATIONS,
    );
  });
});
