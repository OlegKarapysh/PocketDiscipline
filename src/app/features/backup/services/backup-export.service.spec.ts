import { TestBed } from '@angular/core/testing';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { FALLBACK_CATEGORY_ID } from '../../../core/constants/initial-reward-categories.const';
import type { Goal } from '../../../core/models/goal.model';
import type { RewardCategory } from '../../../core/models/reward-category.model';
import type { WithdrawalRecord } from '../../../core/models/withdrawal.model';
import { BACKUP_FORMAT } from '../constants/backup-format.const';
import type { BackupEnvelope } from '../models/backup-envelope.model';
import type { EncryptedBackupEnvelope } from '../models/encrypted-backup-envelope.model';
import { BackupEncryptionService } from './backup-encryption.service';
import { BackupExportService } from './backup-export.service';

describe('BackupExportService', () => {
  let db: DbService;
  let service: BackupExportService;
  const now = new Date(2026, 0, 2, 9, 5);
  // A backup without its one profile cannot be restored, so none is ever made from a database without it.
  const profile = { id: 1, name: 'Current', balance: 1234, createdAt: 1, updatedAt: 2 };
  const fixtures: Record<string, object> = {
    users: profile,
    tasks: {
      id: 'task',
      title: 'Read',
      type: 'ONEOFF',
      rewardValue: 10,
      isCompleted: false,
      lastCompletedAt: null,
      createdAt: 1,
    },
    goals: {
      id: 'jar-202609081930-123450',
      title: 'Learn',
      rewardValue: 20,
      status: 'ACTIVE',
      completedAt: null,
      createdAt: 1,
    },
    dailyTasks: {
      id: 'daily',
      title: 'Walk',
      createdAt: 1,
      sortOrder: 0,
      difficulties: [{ id: 'easy', name: 'Easy', baseReward: 5 }],
      streak: 0,
      lastCompletedAt: null,
    },
    dailyScores: { date: '2026-01-01', score: 8, rewardEarned: 30, streakAtThisDay: 1, createdAt: 1 },
    pomodoroSessions: {
      id: 'session',
      durationMinutes: 25,
      engagementType: 'work',
      startTime: 1,
      status: 'completed',
      endTime: 2,
      rewardEarned: 100,
    },
    dailyTaskCompletions: {
      id: 'completion',
      taskId: 'daily',
      date: '2026-01-01',
      difficultyId: 'easy',
      rewardEarned: 5,
      completedAt: 2,
    },
    withdrawals: {
      id: 'withdrawal',
      amount: 10,
      title: 'Tea',
      categoryId: 'general',
      date: '2026-01-01',
      timestamp: 2,
    },
    rewards: {
      id: 'reward',
      title: 'Book',
      cost: 50,
      categoryId: 'general',
      type: 'repeatable',
      status: 'active',
      claimCount: 0,
      createdAt: 1,
      updatedAt: 2,
    },
    rewardCategories: {
      id: 'general',
      name: 'General',
      color: '#6b7280',
      icon: 'category',
      isDefault: true,
      isProtected: true,
      createdAt: 1,
    },
    pomodoroRewardRates: { engagementType: 'study', baseReward: 125 },
    ledger: {
      id: 1,
      source: 'withdrawal',
      sourceId: 'withdrawal',
      title: 'Tea',
      amount: -10,
      date: '2026-11-01',
      timestamp: 1,
      balanceAfter: -10,
    },
  };
  const read = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === 'string' ? reader.result : '');
      };
      reader.onerror = () => {
        reject(new Error('Could not read backup'));
      };
      reader.readAsText(file);
    });
  const contents = async () => {
    const file = await service.createBackup({ encrypted: false });
    const text = await read(file);
    return { file, envelope: JSON.parse(text) as BackupEnvelope };
  };

  beforeEach(async () => {
    db = await openEmptyDb();
    await db.users.add(profile);
    service = TestBed.inject(BackupExportService);
    vi.setSystemTime(now);
  });
  afterEach(() => vi.useRealTimers());

  it('exports every table with every stored row unchanged', async () => {
    for (const table of db.tables) {
      const row = fixtures[table.name];
      expect(row, `Missing fixture for table ${table.name}`).toBeDefined();
      await table.put(row);
    }
    const { envelope } = await contents();
    expect(Object.keys(envelope.data).sort()).toEqual(db.tables.map((table) => table.name).sort());
    for (const table of db.tables) {
      expect(envelope.data[table.name], table.name).toEqual(await table.toArray());
    }
    expect(envelope.data['withdrawals'][0]).not.toHaveProperty('notes');
    expect(envelope.data['goals'][0]).toHaveProperty('id', 'jar-202609081930-123450');
    expect(envelope.data['dailyScores'][0]).toHaveProperty('date', '2026-01-01');
    expect(envelope.data['pomodoroRewardRates'][0]).toHaveProperty('engagementType', 'study');
  });

  it('includes empty tables and the versioned envelope in a locally named text file', async () => {
    const { file, envelope } = await contents();
    expect(envelope).toMatchObject({
      format: BACKUP_FORMAT,
      formatVersion: 1,
      schemaVersion: db.verno,
      exportedAt: now.toISOString(),
      encrypted: false,
    });
    expect(envelope.appVersion).not.toBe('');
    expect(envelope.data).toEqual({
      ...Object.fromEntries(db.tables.map((table) => [table.name, []])),
      users: [profile],
    });
    expect(file.name).toBe('pocket-discipline-2026-01-02-0905.txt');
    expect(file.type).toBe('text/plain');
  });

  it('stamps the file with the export time written into its envelope', async () => {
    vi.setSystemTime(new Date(2026, 0, 2, 9, 5, 7, 123));
    // The clock moves on while the tables are read, so the file is built after the envelope's instant.
    const users = db.tables.find((table) => table.name === 'users')!;
    const readUsers = users.toArray.bind(users);
    const read = vi.spyOn(users, 'toArray').mockImplementation(() => {
      vi.setSystemTime(new Date(2026, 0, 2, 9, 6));
      return readUsers();
    });
    const { file, envelope } = await contents();
    expect(read).toHaveBeenCalled();
    expect(Date.now()).toBe(new Date(2026, 0, 2, 9, 6).getTime());
    expect(envelope.exportedAt).toBe(new Date(2026, 0, 2, 9, 5, 7, 123).toISOString());
    expect(file.lastModified).toBe(Date.parse(envelope.exportedAt));
  });

  it('never exports half of a concurrent transaction', async () => {
    const readUsers = db.users.toArray.bind(db.users);
    let writing!: Promise<unknown>;
    vi.spyOn(db.users, 'toArray').mockImplementation(() => {
      const result = readUsers();
      writing = Dexie.ignoreTransaction(() =>
        db.transaction('rw', db.users, db.dailyScores, async () => {
          await db.users.put({ ...profile, balance: 100 });
          await db.dailyScores.put({
            date: '2026-01-01',
            score: 8,
            rewardEarned: 100,
            streakAtThisDay: 1,
            createdAt: 1,
          });
        }),
      );
      return result;
    });
    const { envelope } = await contents();
    await writing;
    expect(envelope.data['users']).toEqual([profile]);
    expect(envelope.data['dailyScores'].length).toBe(0);
  });

  describe('a backup that a restore would refuse', () => {
    const passphrase = 'synthetic passphrase 7';

    it.each([
      ['a plain', { encrypted: false } as const],
      ['an encrypted', { encrypted: true, passphrase } as const],
    ])('is not made as %s file, and the message names the damaged value', async (_kind, protection) => {
      await db.goals.put({ ...(fixtures['goals'] as Goal), rewardValue: NaN });

      const failure = service.createBackup(protection);

      await expect(failure).rejects.toMatchObject({
        name: 'BackupExportError',
        code: 'not-restorable',
        message: expect.stringContaining('goals[0].rewardValue') as string,
      });
    });

    // A tab still running the version before the upgrade goes on writing to the upgraded database.
    it('is repaired first when an older version of the app stored the row after the upgrade', async () => {
      await db.rewardCategories.put(fixtures['rewardCategories'] as RewardCategory);
      await db.withdrawals.put({ ...(fixtures['withdrawals'] as WithdrawalRecord), categoryId: 'deleted' });

      const { envelope } = await contents();

      expect(envelope.data['withdrawals'][0]).toHaveProperty('categoryId', FALLBACK_CATEGORY_ID);
      expect(envelope.data['withdrawals']).toEqual(await db.withdrawals.toArray());
      expect(envelope.data['users']).toEqual([profile]);
    });

    it('is repaired first when the General category itself is missing', async () => {
      await db.withdrawals.put({ ...(fixtures['withdrawals'] as WithdrawalRecord), categoryId: FALLBACK_CATEGORY_ID });

      const { envelope } = await contents();

      expect(envelope.data['rewardCategories']).toEqual([expect.objectContaining({ id: FALLBACK_CATEGORY_ID })]);
      expect(envelope.data['rewardCategories']).toEqual(await db.rewardCategories.toArray());
    });

    it('is told by the file, not the stored row: an undefined field is left out of the file', async () => {
      await db.rewardCategories.put(fixtures['rewardCategories'] as RewardCategory);
      await db.withdrawals.put({ ...(fixtures['withdrawals'] as WithdrawalRecord), notes: undefined });

      const { envelope } = await contents();

      expect(envelope.data['withdrawals'][0]).not.toHaveProperty('notes');
    });
  });

  it('records only the export timestamp without changing other stored values', async () => {
    const user = { id: 1, name: 'Current', balance: 500, balanceSetUpAt: 10, createdAt: 1, updatedAt: 2 };
    await db.users.put(user);
    for (const table of db.tables.filter((table) => table.name !== 'users')) {
      await table.put(fixtures[table.name]);
    }
    const before = await Promise.all(
      db.tables.filter((table) => table.name !== 'users').map((table) => table.toArray()),
    );
    await service.recordExport();
    expect(await db.users.get(1)).toEqual({ ...user, lastExportedAt: now.getTime() });
    expect(
      await Promise.all(db.tables.filter((table) => table.name !== 'users').map((table) => table.toArray())),
    ).toEqual(before);
  });

  describe('protection', () => {
    const passphrase = 'synthetic passphrase 7';
    const seed = async () => {
      for (const table of db.tables) await table.put(fixtures[table.name]);
    };

    it('writes a plain backup exactly as before when protection is off', async () => {
      await seed();
      const text = await read(await service.createBackup({ encrypted: false }));
      const data: Record<string, unknown[]> = {};
      for (const table of db.tables) data[table.name] = await table.toArray();
      const parsed = JSON.parse(text) as BackupEnvelope;
      expect(text).toBe(
        JSON.stringify(
          {
            format: BACKUP_FORMAT,
            formatVersion: 1,
            schemaVersion: db.verno,
            appVersion: parsed.appVersion,
            exportedAt: now.toISOString(),
            encrypted: false,
            data,
          },
          null,
          2,
        ),
      );
    });

    it('locks the data in an encrypted file with the plain file name, type, time and header', async () => {
      await seed();
      const file = await service.createBackup({ encrypted: true, passphrase });
      const envelope = JSON.parse(await read(file)) as EncryptedBackupEnvelope;
      expect(file.name).toBe('pocket-discipline-2026-01-02-0905.txt');
      expect(file.type).toBe('text/plain');
      expect(file.lastModified).toBe(now.getTime());
      expect(Object.keys(envelope)).toEqual([
        'format',
        'formatVersion',
        'schemaVersion',
        'appVersion',
        'exportedAt',
        'encrypted',
        'encryption',
      ]);
      expect(envelope).toMatchObject({
        format: BACKUP_FORMAT,
        formatVersion: 1,
        schemaVersion: db.verno,
        exportedAt: now.toISOString(),
        encrypted: true,
      });
      expect(envelope).not.toHaveProperty('data');
      expect(Object.keys(envelope.encryption).sort()).toEqual(
        ['algorithm', 'ciphertext', 'iterations', 'iv', 'kdf', 'salt'].sort(),
      );
    });

    it('holds exactly the data a plain backup of the same database holds', async () => {
      await seed();
      const plain = JSON.parse(await read(await service.createBackup({ encrypted: false }))) as BackupEnvelope;
      const locked = JSON.parse(
        await read(await service.createBackup({ encrypted: true, passphrase })),
      ) as EncryptedBackupEnvelope;
      expect(await TestBed.inject(BackupEncryptionService).decrypt(locked, locked.encryption, passphrase)).toEqual(
        plain.data,
      );
    });

    it('leaves no table name, title or date readable in the file', async () => {
      await seed();
      const text = await read(await service.createBackup({ encrypted: true, passphrase }));
      const { encryption } = JSON.parse(text) as EncryptedBackupEnvelope;
      // Base64 hides plain text too, so the bytes behind it are searched as well. The quotes the data has
      // around every value keep a short title from turning up in the random bytes by chance.
      const readable = text + atob(encryption.ciphertext);
      for (const secret of [
        ...db.tables.map((table) => table.name),
        'Read',
        'Learn',
        'Walk',
        'Tea',
        'Book',
        '2026-01-01',
      ])
        expect(readable, secret).not.toContain(`"${secret}"`);
    });
  });
});
