import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RowRepairMigrationService } from './row-repair-migration.service';
import type { DbService } from './db.service';
import { openEmptyDb } from '../shared/testing/empty-db';
import { FALLBACK_CATEGORY_ID, INITIAL_REWARD_CATEGORIES } from '../core/constants/initial-reward-categories.const';

type Row = Record<string, unknown>;

describe('RowRepairMigrationService', () => {
  let service: RowRepairMigrationService;
  let db: DbService;

  const migrate = async (table: string, rows: Row[]): Promise<Row[]> => {
    await db.table(table).bulkAdd(rows);

    await db.transaction('rw', db.tables, (tx) => service.migrate(tx));

    return db.table<Row>(table).toArray();
  };

  beforeEach(async () => {
    db = await openEmptyDb();
    await db.rewardCategories.bulkAdd([...INITIAL_REWARD_CATEGORIES]);
    service = TestBed.inject(RowRepairMigrationService);
  });

  it.each(['rewards', 'withdrawals'])('should move the %s of a category that is gone to General', async (table) => {
    const rows = await migrate(table, [
      { id: 'a', title: 'Tea', categoryId: 'cat-food' },
      { id: 'b', title: 'Book', categoryId: 'deleted' },
    ]);

    expect(rows).toEqual([
      { id: 'a', title: 'Tea', categoryId: 'cat-food' },
      { id: 'b', title: 'Book', categoryId: FALLBACK_CATEGORY_ID },
    ]);
  });

  it('should make a daily-task reward zero when it is negative or not a number', async () => {
    const level = (id: string, baseReward: unknown) => ({ id, name: id, baseReward });

    const [task] = await migrate('dailyTasks', [
      {
        id: 'task',
        title: 'Run',
        streak: 3,
        difficulties: [
          level('paid', 100),
          level('zero', 0),
          level('minus', -5),
          level('none', null),
          level('nan', NaN),
        ],
      },
    ]);

    expect(task).toEqual({
      id: 'task',
      title: 'Run',
      streak: 3,
      difficulties: [level('paid', 100), level('zero', 0), level('minus', 0), level('none', 0), level('nan', 0)],
    });
  });

  it('should make a negative reward of a completion zero', async () => {
    const rows = await migrate('dailyTaskCompletions', [
      { id: 'a', rewardEarned: 100 },
      { id: 'b', rewardEarned: -5 },
    ]);

    expect(rows).toEqual([
      { id: 'a', rewardEarned: 100 },
      { id: 'b', rewardEarned: 0 },
    ]);
  });

  it('should bring back the General category when a row needs it', async () => {
    await db.rewardCategories.delete(FALLBACK_CATEGORY_ID);

    await migrate('withdrawals', [{ id: 'a', categoryId: 'deleted' }]);

    expect(await db.rewardCategories.get(FALLBACK_CATEGORY_ID)).toEqual(
      INITIAL_REWARD_CATEGORIES.find(({ id }) => id === FALLBACK_CATEGORY_ID),
    );
  });

  it('should not add the General category when no row needs it', async () => {
    await db.rewardCategories.delete(FALLBACK_CATEGORY_ID);

    await migrate('withdrawals', [{ id: 'a', categoryId: 'cat-food' }]);

    expect(await db.rewardCategories.get(FALLBACK_CATEGORY_ID)).toBeUndefined();
  });

  it('should write back only the rows it repairs', async () => {
    const written = vi.fn();
    db.withdrawals.hook('updating', (_changes, id) => {
      written(id);
    });

    await migrate('withdrawals', [
      { id: 'a', categoryId: 'cat-food' },
      { id: 'b', categoryId: 'deleted' },
    ]);

    expect(written.mock.calls).toEqual([['b']]);
  });
});
