import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DailyTaskOrderMigrationService } from './daily-task-order-migration.service';
import { openEmptyDb } from '../shared/testing/empty-db';

type Row = Record<string, unknown>;

describe('DailyTaskOrderMigrationService', () => {
  let service: DailyTaskOrderMigrationService;

  const migrate = async (tasks: Row[]): Promise<Row[]> => {
    const db = await openEmptyDb();
    await db.table('dailyTasks').bulkAdd(tasks);

    await db.transaction('rw', db.tables, (tx) => service.migrate(tx));

    return db.table<Row>('dailyTasks').toArray();
  };

  beforeEach(() => {
    service = TestBed.inject(DailyTaskOrderMigrationService);
  });

  it('should number the tasks in the order they were listed in, whatever order they were created in', async () => {
    const tasks = await migrate([
      { id: 'c', title: 'Stretch', createdAt: 1 },
      { id: 'a', title: 'Read', createdAt: 3 },
      { id: 'b', title: 'Run', createdAt: 2 },
    ]);

    expect(tasks.map(({ id, sortOrder }) => ({ id, sortOrder }))).toEqual([
      { id: 'a', sortOrder: 0 },
      { id: 'b', sortOrder: 1 },
      { id: 'c', sortOrder: 2 },
    ]);
  });

  it('should number detached tasks in primary key order, as the upgrade visits stored ones', () => {
    const rows: Row[] = [
      { id: 'b', title: 'Run' },
      { id: 'B', title: 'Swim' },
      { id: 'a', title: 'Read' },
    ];

    service.orderRows(rows);

    expect(rows).toEqual([
      { id: 'B', title: 'Swim', sortOrder: 0 },
      { id: 'a', title: 'Read', sortOrder: 1 },
      { id: 'b', title: 'Run', sortOrder: 2 },
    ]);
  });

  it('should leave the rest of each task as it was', async () => {
    const [task] = await migrate([
      { id: 'a', title: 'Read', createdAt: 3, streak: 4, lastCompletedAt: 5, difficulties: [] },
    ]);

    expect(task).toEqual({
      id: 'a',
      title: 'Read',
      createdAt: 3,
      streak: 4,
      lastCompletedAt: 5,
      difficulties: [],
      sortOrder: 0,
    });
  });
});
