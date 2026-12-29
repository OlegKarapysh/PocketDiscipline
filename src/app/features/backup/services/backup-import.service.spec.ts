import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { backupFixture } from '../testing/backup.fixture';
import { encryptedBackupFixture } from '../testing/encrypted-backup.fixture';
import type { LockedBackup } from '../models/locked-backup.model';
import type { ValidatedBackup } from '../models/validated-backup.model';
import { BACKUP_TABLES } from '../validation/backup-schema.const';
import { BackupExportService } from './backup-export.service';
import { BackupImportService } from './backup-import.service';

describe('BackupImportService', () => {
  let db: DbService;
  beforeEach(async () => {
    db = await openEmptyDb();
  });
  const preparePlain = async (input: File): Promise<ValidatedBackup> => {
    const prepared = await TestBed.inject(BackupImportService).prepare(input);
    if ('locked' in prepared) throw new Error('Expected a plain backup');
    return prepared;
  };
  it('covers every database table and prepares without writing to the real database', async () => {
    expect(Object.keys(BACKUP_TABLES).sort()).toEqual(db.tables.map((table) => table.name).sort());
    const input = backupFixture();
    const result = await preparePlain({
      size: 10,
      text: () => Promise.resolve(JSON.stringify(input)),
    } as File);
    expect(result.envelope).toEqual(input);
    expect(result.balance).toBe(-12);
    expect(result.transformed).toBe(false);
    expect(await Promise.all(db.tables.map((table) => table.count()))).toEqual(db.tables.map(() => 0));
  });
  it('prepares older schema seed identities once for review and retry', async () => {
    const input = backupFixture(1);
    const prepared = await preparePlain({
      size: 10,
      text: () => Promise.resolve(JSON.stringify(input)),
    } as File);
    expect(prepared.transformed).toBe(true);
    expect(prepared.envelope.schemaVersion).toBe(1);
    expect(Object.keys(prepared.envelope.data).sort()).toEqual(db.tables.map((table) => table.name).sort());
  });

  async function seed() {
    const source = backupFixture();
    for (const table of db.tables) await table.bulkAdd(source.data[table.name]);
    return source;
  }
  const file = (value: unknown) => ({ size: 10, text: () => Promise.resolve(JSON.stringify(value)) }) as File;

  it('replaces every store, removes destination rows and overrides only lastExportedAt', async () => {
    const original = await seed();
    const service = TestBed.inject(BackupImportService);
    const baseline = await service.snapshot();
    const incoming = backupFixture();
    incoming.data['tasks'] = [];
    const prepared = await preparePlain(file(incoming));
    await service.replace(prepared, baseline);
    const expected = structuredClone(incoming.data);
    Object.assign(expected['users'][0] as object, { lastExportedAt: Date.parse(incoming.exportedAt) });
    for (const table of db.tables) expect(await table.toArray(), table.name).toEqual(expected[table.name]);
    expect(original.data['tasks'].length).toBe(1);
    expect(prepared.envelope.data).toEqual(incoming.data);
  });

  it('restores a version 11 backup with rows that version could store, and the result can be backed up again', async () => {
    await seed();
    const service = TestBed.inject(BackupImportService);
    const incoming = backupFixture(11);
    Object.assign(incoming.data['withdrawals'][0] as object, { categoryId: 'deleted' });
    Object.assign(incoming.data['dailyTasks'][0] as object, {
      difficulties: [{ id: 'easy', name: 'Easy', baseReward: null }],
    });

    await service.replace(await preparePlain(file(incoming)), await service.snapshot());

    expect((await db.withdrawals.toArray())[0].categoryId).toBe('cat-general');
    expect((await db.dailyTasks.toArray())[0].difficulties).toEqual([{ id: 'easy', name: 'Easy', baseReward: 0 }]);
    await expect(TestBed.inject(BackupExportService).createBackup({ encrypted: false })).resolves.toBeInstanceOf(File);
  });

  it('refuses a changed title even when counts and balance are unchanged', async () => {
    await seed();
    const service = TestBed.inject(BackupImportService);
    const baseline = await service.snapshot();
    await db.tasks.update('task', { title: 'Changed elsewhere' });
    const changed = await service.snapshot();
    expect(changed.counts).toEqual(baseline.counts);
    expect(changed.balance).toBe(baseline.balance);
    const prepared = await preparePlain(file(backupFixture()));
    await expect(service.replace(prepared, baseline)).rejects.toMatchObject({ code: 'device-changed' });
    expect((await service.snapshot()).canonical).toBe(changed.canonical);
  });

  it('ignores object property order but preserves meaningful nested array order', async () => {
    await seed();
    const service = TestBed.inject(BackupImportService);
    const task = (await db.dailyTasks.get('daily'))!;
    await db.dailyTasks.put({
      ...task,
      difficulties: [...task.difficulties, { id: 'hard', name: 'Hard', baseReward: 20 }],
    });
    const before = await service.snapshot();
    const profile = (await db.users.get(1))!;
    await db.users.put({
      updatedAt: profile.updatedAt,
      createdAt: profile.createdAt,
      balance: profile.balance,
      name: profile.name,
      id: profile.id,
    });
    expect((await service.snapshot()).canonical).toBe(before.canonical);
    await db.users.put({ ...profile, balanceSetUpAt: undefined });
    expect((await service.snapshot()).canonical).not.toBe(before.canonical);
    await db.users.put(profile);
    await db.dailyTasks.update('daily', {
      difficulties: [{ id: 'hard', name: 'Hard', baseReward: 20 }, ...task.difficulties],
    });
    expect((await service.snapshot()).canonical).not.toBe(before.canonical);
  });

  it('rolls back a real duplicate-key insertion after clearing and permits retry with retained prepared seeds', async () => {
    await seed();
    const service = TestBed.inject(BackupImportService);
    const baseline = await service.snapshot();
    const prepared = await preparePlain(file(backupFixture(1)));
    const retained = structuredClone(prepared);
    let inserted = 0;
    const failInsert = () => {
      if (++inserted === 2) throw new Error('Synthetic write failure');
    };
    db.goals.hook('creating', failInsert);
    try {
      await expect(service.replace(prepared, baseline)).rejects.toMatchObject({ code: 'storage-failed' });
    } finally {
      db.goals.hook('creating').unsubscribe(failInsert);
    }
    expect(inserted).toBeGreaterThanOrEqual(2);
    expect((await service.snapshot()).canonical).toBe(baseline.canonical);
    expect(prepared).toEqual(retained);
    await service.replace(prepared, baseline);
    expect(await db.goals.toArray()).toEqual(expect.arrayContaining(retained.envelope.data['goals']));
    expect(await db.goals.count()).toBe(retained.envelope.data['goals'].length);
  });

  describe('encrypted backups', () => {
    const passphrase = 'synthetic passphrase';
    const counts = () => Promise.all(db.tables.map((table) => table.count()));
    const lockedFile = async (envelope = backupFixture()) => file(await encryptedBackupFixture(passphrase, envelope));
    const lock = async (envelope = backupFixture()): Promise<LockedBackup> => {
      const prepared = await TestBed.inject(BackupImportService).prepare(await lockedFile(envelope));
      if (!('locked' in prepared)) throw new Error('Expected a locked backup');
      return prepared;
    };

    it('returns a locked backup carrying the readable header, and writes nothing', async () => {
      const input = backupFixture();
      const prepared = await TestBed.inject(BackupImportService).prepare(await lockedFile(input));
      expect(prepared).toMatchObject({
        locked: true,
        header: {
          format: input.format,
          formatVersion: input.formatVersion,
          schemaVersion: input.schemaVersion,
          appVersion: input.appVersion,
          exportedAt: input.exportedAt,
        },
      });
      expect(await counts()).toEqual(db.tables.map(() => 0));
    });

    it('unlocks to exactly what the plain file of the same backup prepares', async () => {
      const unlocked = await TestBed.inject(BackupImportService).unlock(await lock(), passphrase);
      expect(unlocked).toEqual(await preparePlain(file(backupFixture())));
    });

    it('upgrades an older encrypted backup exactly as its plain twin', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      onTestFinished(() => void vi.useRealTimers());
      const unlocked = await TestBed.inject(BackupImportService).unlock(await lock(backupFixture(10)), passphrase);
      expect(unlocked.transformed).toBe(true);
      expect(unlocked).toEqual(await preparePlain(file(backupFixture(10))));
    });

    it('refuses a wrong passphrase as often as it is tried, writing nothing', async () => {
      const service = TestBed.inject(BackupImportService);
      const locked = await lock();
      for (const attempt of ['wrong one', 'wrong two'])
        await expect(service.unlock(locked, attempt)).rejects.toMatchObject({ code: 'wrong-passphrase' });
      expect(await counts()).toEqual(db.tables.map(() => 0));
      expect((await service.unlock(locked, passphrase)).counts['tasks']).toBe(1);
    });

    it('checks the decrypted data as it checks a plain file', async () => {
      const service = TestBed.inject(BackupImportService);
      const broken = backupFixture();
      broken.data['tasks'] = [{ id: 'task' }];
      await expect(service.unlock(await lock(broken), passphrase)).rejects.toMatchObject({ code: 'invalid-row' });
      const notJson = await encryptedBackupFixture(passphrase, backupFixture(), {
        plaintext: new TextEncoder().encode('not json'),
      });
      const prepared = (await service.prepare(file(notJson))) as LockedBackup;
      await expect(service.unlock(prepared, passphrase)).rejects.toMatchObject({ code: 'invalid-json' });
    });

    it('restores every table from an unlocked backup', async () => {
      await seed();
      const service = TestBed.inject(BackupImportService);
      const incoming = backupFixture();
      incoming.data['tasks'] = [];
      const unlocked = await service.unlock(await lock(incoming), passphrase);
      await service.replace(unlocked, await service.snapshot());
      const expected = structuredClone(incoming.data);
      Object.assign(expected['users'][0] as object, { lastExportedAt: Date.parse(incoming.exportedAt) });
      for (const table of db.tables) expect(await table.toArray(), table.name).toEqual(expected[table.name]);
    });
  });
});
