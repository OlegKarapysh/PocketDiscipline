import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { MAX_BACKUP_BYTES } from '../constants/backup-import.const';
import { backupFixture, largeBackupFixture } from '../testing/backup.fixture';
import type { BackupEnvelope } from '../models/backup-envelope.model';
import { BackupValidationService } from './backup-validation.service';
import { BACKUP_FIELDS } from '../validation/backup-schema.const';

describe('BackupValidationService', () => {
  let service: BackupValidationService;
  let db: DbService;
  const file = (value: unknown) => ({ size: 10, text: () => Promise.resolve(JSON.stringify(value)) }) as File;
  beforeEach(async () => {
    db = await openEmptyDb();
    service = TestBed.inject(BackupValidationService);
  });

  it('accepts all stored fields and permitted historical missing parents without writes', async () => {
    const input = backupFixture();
    expect(await service.validate(file(input), db.verno)).toEqual(input);
    expect(await Promise.all(db.tables.map((table) => table.count()))).toEqual(db.tables.map(() => 0));
  });

  it('bounds bytes before reading and permits exactly the limit', async () => {
    const read = vi.fn(() => Promise.resolve(JSON.stringify(backupFixture())));
    await expect(
      service.validate({ size: MAX_BACKUP_BYTES + 1, text: read } as unknown as File, 11),
    ).rejects.toMatchObject({ code: 'too-large' });
    expect(read).not.toHaveBeenCalled();
    await expect(
      service.validate({ size: MAX_BACKUP_BYTES, text: read } as unknown as File, 11),
    ).resolves.toBeDefined();
  });

  it.each([
    ['format', 'other', 'invalid-header'],
    ['formatVersion', '1', 'invalid-header'],
    ['schemaVersion', 0, 'invalid-header'],
    ['encrypted', 'false', 'invalid-header'],
    ['exportedAt', '2026-02-30T00:00:00.000Z', 'invalid-header'],
    ['appVersion', '01.0.0', 'invalid-header'],
    ['appVersion', '0.0.0-01', 'invalid-header'],
    ['appVersion', '0.0.1', 'update-required'],
    ['formatVersion', 2, 'update-required'],
    ['schemaVersion', 12, 'update-required'],
  ])('rejects invalid header %s=%s', async (key, value, code) => {
    await expect(service.validate(file({ ...backupFixture(), [key]: value }), 11)).rejects.toMatchObject({ code });
  });

  it('compares numeric/prerelease SemVer precedence and ignores build metadata', async () => {
    for (const appVersion of ['0.0.0-alpha.2', '0.0.0-alpha.10', '0.0.0+build.10']) {
      await expect(service.validate(file({ ...backupFixture(), appVersion }), 11)).resolves.toBeDefined();
    }
    for (const appVersion of ['0.0.10', '0.10.0', '10.0.0', '1.0.0-beta.2']) {
      await expect(service.validate(file({ ...backupFixture(), appVersion }), 11)).rejects.toMatchObject({
        code: 'update-required',
      });
    }
  });

  describe('encrypted files', () => {
    const { data: _data, encrypted: _plain, ...header } = backupFixture();
    const encryption = {
      algorithm: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA-256',
      iterations: 600000,
      salt: 'AAECAwQFBgcICQoLDA0ODw==',
      iv: 'oKGio6Slpqeoqaqr',
      ciphertext: 'T67YKtWI+GkcXH8ueBRpvv/Dn00z0ByfKgELWgeKO09aNRVQ',
    };
    const locked = (block: unknown = encryption, extra: object = {}) => ({
      ...header,
      encrypted: true,
      encryption: block,
      ...extra,
    });

    it('returns a valid encrypted file as an encrypted envelope without reading data', async () => {
      expect(await service.validate(file(locked()), 11)).toEqual(locked());
    });

    it('refuses a newer encrypted file before anything about encryption', async () => {
      await expect(service.validate(file({ ...header, encrypted: true, schemaVersion: 12 }), 11)).rejects.toMatchObject(
        {
          code: 'update-required',
        },
      );
    });

    it('refuses a plain file that carries an encryption block', async () => {
      await expect(service.validate(file({ ...backupFixture(), encryption }), 11)).rejects.toMatchObject({
        code: 'invalid-header',
      });
    });

    it.each<[string, unknown]>([
      ['a data key', locked(encryption, { data: backupFixture().data })],
      ['no block', { ...header, encrypted: true }],
      ['a block that is not an object', locked('AES-256-GCM')],
      ['a block that is an array', locked([encryption])],
      ['no algorithm', locked({ ...encryption, algorithm: undefined })],
      ['an algorithm that is not a string', locked({ ...encryption, algorithm: 256 })],
      ['no kdf', locked({ ...encryption, kdf: undefined })],
      ['a kdf that is not a string', locked({ ...encryption, kdf: null })],
      ['an extra field', locked({ ...encryption, memory: 65536 })],
      ['a missing field', locked({ ...encryption, ciphertext: undefined })],
      ['iterations as a string', locked({ ...encryption, iterations: '600000' })],
      ['a salt that is not a string', locked({ ...encryption, salt: [0, 1, 2] })],
      [
        'whitespace in the base64',
        locked({ ...encryption, ciphertext: `${encryption.ciphertext.slice(0, 8)} ${encryption.ciphertext.slice(8)}` }),
      ],
      ['missing padding', locked({ ...encryption, salt: 'AAECAwQFBgcICQoLDA0ODw' })],
      ['non-canonical trailing bits', locked({ ...encryption, salt: 'AAECAwQFBgcICQoLDA0ODx==' })],
      ['characters outside base64', locked({ ...encryption, iv: 'oKGio6Slpqeoqa*r' })],
      ['a 15-byte salt', locked({ ...encryption, salt: 'AAECAwQFBgcICQoLDA0O' })],
      ['an 11-byte IV', locked({ ...encryption, iv: 'oKGio6Slpqeoqao=' })],
      ['a 16-byte ciphertext', locked({ ...encryption, ciphertext: 'MDEyMzQ1Njc4OTo7PD0+Pw==' })],
      ['iterations of 599 999', locked({ ...encryption, iterations: 599999 })],
      ['iterations of 1.5', locked({ ...encryption, iterations: 1.5 })],
    ])('refuses %s as an invalid header', async (_case, value) => {
      await expect(service.validate(file(value), 11)).rejects.toMatchObject({ code: 'invalid-header' });
    });

    it.each<[string, unknown]>([
      ['an unknown algorithm', locked({ ...encryption, algorithm: 'ChaCha20-Poly1305' })],
      ['an unknown kdf', locked({ ...encryption, kdf: 'scrypt' })],
      ['iterations of 10 000 001', locked({ ...encryption, iterations: 10_000_001 })],
    ])('refuses %s as needing an update', async (_case, value) => {
      await expect(service.validate(file(value), 11)).rejects.toMatchObject({ code: 'update-required' });
    });

    it('checks the method before its fields: a later KDF with its own parameters needs an update', async () => {
      const { iterations: _iterations, ...rest } = encryption;
      await expect(
        service.validate(file(locked({ ...rest, kdf: 'Argon2id', memory: 65536 })), 11),
      ).rejects.toMatchObject({ code: 'update-required' });
    });

    it('accepts the largest iteration count it can read', async () => {
      const value = locked({ ...encryption, iterations: 10_000_000 });
      expect(await service.validate(file(value), 11)).toEqual(value);
    });
  });

  it('reports unreadable files and malformed JSON safely', async () => {
    await expect(service.validate({ size: 1, text: () => Promise.resolve('{') } as File, 11)).rejects.toMatchObject({
      code: 'invalid-json',
    });
    await expect(
      service.validate(
        {
          size: 1,
          text: () => Promise.reject(new Error('private data')),
        } as unknown as File,
        11,
      ),
    ).rejects.toMatchObject({ code: 'file-read' });
  });

  it.each(Object.keys(backupFixture().data))('rejects unknown fields and duplicates in %s', async (table) => {
    const input = backupFixture();
    input.data[table] = input.data[table].map((row) => ({ ...(row as object), unexpected: true }));
    await expect(service.validate(file(input), 11)).rejects.toMatchObject({ code: 'invalid-row' });
    const duplicate = backupFixture();
    duplicate.data[table].push(duplicate.data[table][0]);
    await expect(service.validate(file(duplicate), 11)).rejects.toMatchObject({ code: 'duplicate-key' });
  });

  it.each(
    Object.entries(BACKUP_FIELDS).flatMap(([table, fields]) => Object.keys(fields).map((field) => [table, field])),
  )('rejects an invalid type in %s.%s without writing', async (table, field) => {
    const input = backupFixture();
    Object.assign(input.data[table][0] as object, { [field]: { invalid: true } });
    await expect(service.validate(file(input), 11)).rejects.toMatchObject({ code: 'invalid-row' });
    expect(await Promise.all(db.tables.map((table) => table.count()))).toEqual(db.tables.map(() => 0));
  });

  it.each([
    ['users', 'balance', 1.5],
    ['tasks', 'rewardValue', -1],
    ['goals', 'rewardValue', Number.MAX_SAFE_INTEGER + 1],
    ['dailyTasks', 'streak', -1],
    ['dailyScores', 'date', '2025-02-29'],
    ['dailyScores', 'score', 11],
    ['pomodoroSessions', 'startTime', 9e15],
    ['pomodoroRewardRates', 'baseReward', 0],
    ['withdrawals', 'amount', null],
    ['rewards', 'updatedAt', null],
    ['rewardCategories', 'isDefault', 1],
  ])('rejects invalid %s.%s', async (table, field, value) => {
    const input = backupFixture();
    Object.assign(input.data[table][0] as object, { [field]: value });
    await expect(service.validate(file(input), 11)).rejects.toMatchObject({ code: 'invalid-row' });
  });

  it.each(['#abc', '#ABCDEF', '#aBcDeF', ''])('preserves allowed color %s', async (color) => {
    const input = backupFixture();
    Object.assign(input.data['rewardCategories'][0] as object, { color });
    expect(await service.validate(file(input), 11)).toEqual(input);
  });
  it.each(['red', 'var(--color)', '#abcd', '#fff;display:none', ' #fff'])('rejects color %s', async (color) => {
    const input = backupFixture();
    Object.assign(input.data['rewardCategories'][0] as object, { color });
    await expect(service.validate(file(input), 11)).rejects.toMatchObject({ code: 'invalid-row' });
  });

  it('rejects required references, missing/extra tables and malformed nested rewards', async () => {
    const input = backupFixture();
    input.data['rewardCategories'] = [];
    await expect(service.validate(file(input), 11)).rejects.toMatchObject({ code: 'invalid-reference' });
    const missing = backupFixture();
    delete missing.data['goals'];
    await expect(service.validate(file(missing), 11)).rejects.toMatchObject({ code: 'invalid-row' });
    const extra = backupFixture();
    extra.data['extra'] = [];
    await expect(service.validate(file(extra), 11)).rejects.toMatchObject({ code: 'invalid-row' });
    const nested = backupFixture();
    Object.assign(nested.data['dailyTasks'][0] as object, { difficulties: [{ id: 'x', name: 'x', baseReward: 1.5 }] });
    await expect(service.validate(file(nested), 11)).rejects.toMatchObject({ code: 'invalid-row' });
    Object.assign(nested.data['dailyTasks'][0] as object, {
      difficulties: [
        { id: 'x', name: 'x', baseReward: 0 },
        { id: 'x', name: 'y', baseReward: 1 },
      ],
    });
    await expect(service.validate(file(nested), 11)).rejects.toMatchObject({ code: 'duplicate-key' });
  });

  it('takes the supported schema from the running database rather than a fixed version', async () => {
    const input = { ...backupFixture(), schemaVersion: db.verno + 1 };
    await expect(service.validate(file(input), db.verno)).rejects.toMatchObject({ code: 'update-required' });
    expect(await service.validate(file(input), db.verno + 1)).toEqual(input);
  });

  it('checks a valid five-year history within the file cap', async () => {
    const input = largeBackupFixture();
    const text = JSON.stringify(input);
    const bytes = new TextEncoder().encode(text).length;
    expect(bytes).toBeLessThan(MAX_BACKUP_BYTES);
    const started = performance.now();
    const result = (await service.validate(
      { size: bytes, text: () => Promise.resolve(text) } as File,
      11,
    )) as BackupEnvelope;
    expect(result.data['dailyTaskCompletions']).toHaveLength(36_500);
    expect(result.data['pomodoroSessions']).toHaveLength(21_900);
    console.info(
      `Synthetic five-year validation: ${bytes} bytes, ${Math.round(performance.now() - started)} ms on this desktop.`,
    );
  });
});
