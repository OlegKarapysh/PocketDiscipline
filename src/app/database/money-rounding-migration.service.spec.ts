import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { MoneyRoundingMigrationService } from './money-rounding-migration.service';
import { openEmptyDb } from '../shared/testing/empty-db';

type Rows = Record<string, Record<string, unknown>[]>;

describe('MoneyRoundingMigrationService', () => {
  let service: MoneyRoundingMigrationService;

  const migrate = async (rows: Rows): Promise<Rows> => {
    const db = await openEmptyDb();
    await Promise.all(Object.entries(rows).map(([table, seed]) => db.table(table).bulkAdd(seed)));

    await db.transaction('rw', db.tables, (tx) => service.migrate(tx));

    const stored: Rows = {};
    for (const table of Object.keys(rows)) {
      stored[table] = await db.table<Record<string, unknown>>(table).toArray();
    }
    return stored;
  };

  beforeEach(() => {
    service = TestBed.inject(MoneyRoundingMigrationService);
  });

  it('should round the money field of every table to whole hryvnias', async () => {
    const rows = await migrate({
      users: [{ id: 1, name: 'Current', balance: 1234.5 }],
      goals: [{ id: 'g', title: 'Run', rewardValue: 2000 }],
      tasks: [{ id: 't', title: 'Read', rewardValue: 20.4 }],
      dailyTaskCompletions: [{ id: 'c', rewardEarned: 149.6 }],
      dailyScores: [{ date: '2026-09-01', rewardEarned: 750 }],
      pomodoroSessions: [{ id: 'p', rewardEarned: 12.5 }],
      withdrawals: [{ id: 'w', amount: 99.9 }],
      rewards: [{ id: 'r', cost: 2500.55 }],
    });

    expect(rows['users'][0]['balance']).toBe(1235);
    expect(rows['goals'][0]['rewardValue']).toBe(2000);
    expect(rows['tasks'][0]['rewardValue']).toBe(20);
    expect(rows['dailyTaskCompletions'][0]['rewardEarned']).toBe(150);
    expect(rows['dailyScores'][0]['rewardEarned']).toBe(750);
    expect(rows['pomodoroSessions'][0]['rewardEarned']).toBe(13);
    expect(rows['withdrawals'][0]['amount']).toBe(100);
    expect(rows['rewards'][0]['cost']).toBe(2501);
  });

  it('should round the reward of every difficulty inside a daily task', async () => {
    const rows = await migrate({
      dailyTasks: [
        {
          id: 'd',
          title: 'Workout',
          streak: 3,
          difficulties: [
            { id: 'easy', name: 'Easy', baseReward: 100 },
            { id: 'hard', name: 'Hard', baseReward: 312.5 },
          ],
        },
      ],
    });

    expect(rows['dailyTasks'][0]['difficulties']).toEqual([
      { id: 'easy', name: 'Easy', baseReward: 100 },
      { id: 'hard', name: 'Hard', baseReward: 313 },
    ]);
    expect(rows['dailyTasks'][0]['streak']).toBe(3);
  });

  it('should round a balance that drifted to the nearest hryvnia, never to minus zero', async () => {
    // 100 ₴ less 99 ₴ less 1 ₴ as floating-point arithmetic can leave it, a drift just below zero.
    const rows = await migrate({
      users: [
        { id: 1, balance: 0.9999999999999432 },
        { id: 2, balance: 0.3 - 0.1 - 0.2 },
      ],
    });

    expect(rows['users'][0]['balance']).toBe(1);
    expect(Object.is(rows['users'][1]['balance'], 0)).toBe(true);
  });

  it('should leave a value that is not a number untouched', async () => {
    const rows = await migrate({
      pomodoroSessions: [{ id: 'p', status: 'cancelled' }],
      rewards: [{ id: 'r', cost: '12.5' }],
      dailyTasks: [{ id: 'd', difficulties: [{ id: 'easy', baseReward: null }] }],
    });

    expect(rows['pomodoroSessions'][0]).toEqual({ id: 'p', status: 'cancelled' });
    expect(rows['rewards'][0]['cost']).toBe('12.5');
    expect(rows['dailyTasks'][0]['difficulties']).toEqual([{ id: 'easy', baseReward: null }]);
  });

  it('should leave the other fields alone', async () => {
    const rows = await migrate({
      withdrawals: [{ id: 'w', amount: 5.2, title: 'Coffee', timestamp: 1_700_000_000_000 }],
    });

    expect(rows['withdrawals'][0]).toEqual({ id: 'w', amount: 5, title: 'Coffee', timestamp: 1_700_000_000_000 });
  });
});
