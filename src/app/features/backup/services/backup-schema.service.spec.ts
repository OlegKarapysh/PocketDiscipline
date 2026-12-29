import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from '../../../core/models/ledger-entry.model';
import { LedgerSource } from '../../../core/models/ledger-source.enum';
import { backupFixture } from '../testing/backup.fixture';
import { BackupSchemaService } from './backup-schema.service';
import { BackupValidationService } from './backup-validation.service';

describe('BackupSchemaService', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])(
    'upgrades schema %s through every remaining transition',
    (schema) => {
      const source = backupFixture(schema);
      const before = structuredClone(source);
      const result = TestBed.inject(BackupSchemaService).upgrade(source.data, schema, 13);
      TestBed.inject(BackupValidationService).validateData(result, 13);
      expect(Object.keys(result).sort()).toEqual(Object.keys(backupFixture().data).sort());
      expect(source).toEqual(before);
      if (schema < 11) expect(result['pomodoroRewardRates']).toEqual([]);
      if (schema === 1) expect(result['goals'].length).toBeGreaterThan(0);
      if (schema < 8) expect(result['rewardCategories'].length).toBeGreaterThan(0);
    },
  );

  it('rounds historical money including zero and nested rewards and uses primary-key order', () => {
    const source = backupFixture(8);
    Object.assign(source.data['users'][0] as object, { balance: -0.4 });
    source.data['dailyTasks'] = ['z', 'a'].map((id) => ({
      id,
      title: id,
      createdAt: 1,
      streak: 0,
      lastCompletedAt: null,
      difficulties: [{ id: 'easy', name: 'Easy', baseReward: 0.4 }],
    }));
    const result = TestBed.inject(BackupSchemaService).upgrade(source.data, 8, 13);
    expect(result['users'][0]).toHaveProperty('balance', 0);
    expect(result['dailyTasks']).toEqual([
      expect.objectContaining({ id: 'a', sortOrder: 0, difficulties: [{ id: 'easy', name: 'Easy', baseReward: 0 }] }),
      expect.objectContaining({ id: 'z', sortOrder: 1 }),
    ]);
  });

  it('repairs what older versions could store, so the result is valid, and leaves the source alone', () => {
    const source = backupFixture(11);
    source.data['withdrawals'].push({ ...(source.data['withdrawals'][0] as object), id: 'orphan', categoryId: 'gone' });
    Object.assign(source.data['rewards'][0] as object, { categoryId: 'gone' });
    Object.assign(source.data['dailyTasks'][0] as object, {
      difficulties: [
        { id: 'easy', name: 'Easy', baseReward: 5 },
        { id: 'hard', name: 'Hard', baseReward: -5 },
      ],
    });
    const before = structuredClone(source);

    const result = TestBed.inject(BackupSchemaService).upgrade(source.data, 11, 13);

    TestBed.inject(BackupValidationService).validateData(result, 13);
    expect(result['withdrawals']).toEqual([
      before.data['withdrawals'][0],
      { ...(before.data['withdrawals'][1] as object), categoryId: 'cat-general' },
    ]);
    expect(result['rewards'][0]).toHaveProperty('categoryId', 'cat-general');
    expect(result['dailyTasks'][0]).toHaveProperty('difficulties', [
      { id: 'easy', name: 'Easy', baseReward: 5 },
      { id: 'hard', name: 'Hard', baseReward: 0 },
    ]);
    expect(source).toEqual(before);
  });

  it('adds the General category to an older backup that has none, once a row is moved to it', () => {
    const source = backupFixture(11);
    source.data['rewardCategories'] = [];

    const result = TestBed.inject(BackupSchemaService).upgrade(source.data, 11, 13);

    TestBed.inject(BackupValidationService).validateData(result, 13);
    expect(result['rewardCategories']).toEqual([expect.objectContaining({ id: 'cat-general', isProtected: true })]);
  });

  it('fills the ledger of an older backup from its history, up to its balance', () => {
    const result = TestBed.inject(BackupSchemaService).upgrade(backupFixture(12).data, 12, 13);

    const expected = backupFixture().data['ledger'] as LedgerEntry[];
    const entries = result['ledger'] as LedgerEntry[];
    const amounts = (rows: LedgerEntry[]) => rows.map((row) => [row.source, row.sourceId, row.title, row.amount]);
    expect(amounts(entries)).toEqual(expect.arrayContaining(amounts(expected)));
    expect(entries).toHaveLength(expected.length);
    expect(entries.at(-1)).toMatchObject({ source: LedgerSource.ADJUSTMENT, balanceAfter: -12 });
  });

  it('keeps the entries of a backup that has a ledger', () => {
    const { data } = backupFixture();

    expect(TestBed.inject(BackupSchemaService).upgrade(data, 13, 13)['ledger']).toEqual(data['ledger']);
  });

  it('preserves identity transitions and refuses missing transformations', () => {
    const service = TestBed.inject(BackupSchemaService);
    expect(service.upgrade(backupFixture(6).data, 6, 7)).toEqual(backupFixture(6).data);
    expect(() => service.upgrade(backupFixture().data, 13, 14)).toThrow();
  });
});
