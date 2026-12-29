import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from './db.service';
import { LedgerReconciliationService } from './ledger-reconciliation.service';
import type { DailyScore } from '../core/models/daily-score.model';
import { DisciplineItemType } from '../core/models/discipline-item-type.enum';
import type { DisciplineItem } from '../core/models/discipline-item.model';
import { EngagementType } from '../core/models/engagement-type.enum';
import type { Goal } from '../core/models/goal.model';
import { GOAL_STATUS } from '../core/models/goal.model';
import type { LedgerEntry } from '../core/models/ledger-entry.model';
import { LedgerSource } from '../core/models/ledger-source.enum';
import { PomodoroSessionStatus } from '../core/models/pomodoro-session-status.enum';
import type { PomodoroSession } from '../core/models/pomodoro-session.model';
import { CURRENT_USER_ID } from '../core/models/user.model';
import type { WithdrawalRecord } from '../core/models/withdrawal.model';
import { openEmptyDb } from '../shared/testing/empty-db';

describe('LedgerReconciliationService', () => {
  let service: LedgerReconciliationService;
  let db: DbService;

  const at = (day: number, hour = 12) => new Date(2026, 8, day, hour).getTime();
  const now = at(20);

  const goal: Goal = {
    id: 'goal',
    title: 'Learn Dexie',
    rewardValue: 2000,
    status: GOAL_STATUS.COMPLETED,
    completedAt: at(5),
    createdAt: 0,
  };
  const task: DisciplineItem = {
    id: 'task',
    title: 'Pay the bill',
    type: DisciplineItemType.ONEOFF,
    rewardValue: 50,
    isCompleted: true,
    lastCompletedAt: at(4),
    createdAt: 0,
  };
  const session: PomodoroSession = {
    id: 'session',
    durationMinutes: 25,
    engagementType: EngagementType.WORK,
    startTime: at(2),
    endTime: at(2, 13),
    status: PomodoroSessionStatus.COMPLETED,
    rewardEarned: 100,
  };
  const score: DailyScore = { date: '2026-09-01', score: 9, rewardEarned: 110, streakAtThisDay: 1, createdAt: at(1) };
  const withdrawal: WithdrawalRecord = {
    id: 'withdrawal',
    amount: 80,
    title: 'Coffee',
    categoryId: 'cat-food',
    date: '2026-09-06',
    timestamp: at(6),
  };

  const setBalance = (balance: number) =>
    db.users.put({ id: CURRENT_USER_ID, name: 'Current', balance, createdAt: 0, updatedAt: 0 });

  const storeHistory = async () => {
    await db.goals.add(goal);
    await db.tasks.add(task);
    await db.dailyTasks.add({
      id: 'run',
      title: 'Morning run',
      difficulties: [{ id: 'hard', name: 'Hard', baseReward: 300 }],
      createdAt: 0,
      sortOrder: 0,
      streak: 1,
      lastCompletedAt: at(3),
    });
    await db.dailyTaskCompletions.add({
      id: 'completion',
      taskId: 'run',
      difficultyId: 'hard',
      date: '2026-09-03',
      rewardEarned: 300,
      completedAt: at(3),
    });
    await db.pomodoroSessions.add(session);
    await db.dailyScores.add(score);
    await db.withdrawals.add(withdrawal);
  };

  const reconcile = async () => {
    await db.transaction('rw', db.tables, (tx) => service.reconcile(tx, 'Why'));
    return db.ledger.toArray();
  };
  const brief = (entries: LedgerEntry[]) => entries.map((entry) => [entry.source, entry.date, entry.amount]);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    db = await openEmptyDb();
    service = TestBed.inject(LedgerReconciliationService);
    await setBalance(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should add an entry for every stored earning and withdrawal, oldest first, then one for the rest', async () => {
    await storeHistory();
    await setBalance(3000);

    const entries = await reconcile();

    expect(
      entries.map(({ source, sourceId, title, date, amount, timestamp, balanceAfter }) => [
        source,
        sourceId,
        title,
        date,
        amount,
        timestamp,
        balanceAfter,
      ]),
    ).toEqual([
      [LedgerSource.DAILY_SCORE, '2026-09-01', 'Score 9/10', '2026-09-01', 110, at(1), 110],
      [LedgerSource.POMODORO, 'session', 'Work session, 25 min', '2026-09-02', 100, at(2, 13), 210],
      [LedgerSource.DAILY_TASK, 'completion', 'Morning run (Hard)', '2026-09-03', 300, at(3), 510],
      [LedgerSource.ONE_OFF_TASK, 'task', 'Pay the bill', '2026-09-04', 50, at(4), 560],
      [LedgerSource.GOAL, 'goal', 'Learn Dexie', '2026-09-05', 2000, at(5), 2560],
      [LedgerSource.WITHDRAWAL, 'withdrawal', 'Coffee', '2026-09-06', -80, at(6), 2480],
      [LedgerSource.ADJUSTMENT, null, 'Why', '2026-09-20', 520, now, 3000],
    ]);
  });

  it('should add nothing when run again', async () => {
    await storeHistory();
    await setBalance(3000);
    const entries = await reconcile();

    expect(await reconcile()).toEqual(entries);
  });

  it('should need no adjustment when the entries add up to the balance', async () => {
    await db.goals.add(goal);
    await setBalance(2000);

    expect(brief(await reconcile())).toEqual([[LedgerSource.GOAL, '2026-09-05', 2000]]);
  });

  it('should add nothing for what earned nothing', async () => {
    await db.goals.add({ ...goal, status: GOAL_STATUS.ACTIVE });
    await db.tasks.add({ ...task, isCompleted: false });
    await db.pomodoroSessions.bulkAdd([
      { ...session, id: 'cancelled', status: PomodoroSessionStatus.CANCELLED },
      { ...session, id: 'running', status: PomodoroSessionStatus.ACTIVE },
      { ...session, id: 'unpaid', rewardEarned: undefined },
    ]);
    await db.dailyScores.add({ ...score, score: 5, rewardEarned: 0 });

    expect(await reconcile()).toEqual([]);
  });

  it('should add the difference when a recorded row now earned another amount', async () => {
    await db.dailyScores.add(score);
    await setBalance(110);
    await reconcile();

    await db.dailyScores.update(score.date, { rewardEarned: 500 });
    await setBalance(500);

    expect(brief(await reconcile())).toEqual([
      [LedgerSource.DAILY_SCORE, '2026-09-01', 110],
      [LedgerSource.DAILY_SCORE, '2026-09-01', 390],
    ]);
  });

  it('should take back what a row no longer earns, on the day it was recorded on', async () => {
    await db.goals.add(goal);
    await setBalance(2000);
    await reconcile();

    await db.goals.update('goal', { status: GOAL_STATUS.ACTIVE, completedAt: null });
    await setBalance(0);

    const entries = await reconcile();
    expect(brief(entries)).toEqual([
      [LedgerSource.GOAL, '2026-09-05', 2000],
      [LedgerSource.GOAL, '2026-09-05', -2000],
    ]);
    expect(entries[1].timestamp).toBe(now);
  });

  it('should leave the entry of a deleted row alone, since deleting takes nothing back', async () => {
    await db.goals.add(goal);
    await setBalance(2000);
    const entries = await reconcile();

    await db.goals.delete('goal');

    expect(await reconcile()).toEqual(entries);
  });

  it('should skip old rows it cannot place or add up, and still reach the balance', async () => {
    await db.goals.add({ ...goal, completedAt: null });
    await db.tasks.add({ ...task, rewardValue: Number.NaN });
    await db.dailyScores.add({ ...score, rewardEarned: 1.5 });
    await setBalance(70);

    expect(brief(await reconcile())).toEqual([[LedgerSource.ADJUSTMENT, '2026-09-20', 70]]);
  });

  it('should count from 0 when there is no user yet', async () => {
    await db.users.clear();
    await db.goals.add(goal);

    expect((await reconcile()).at(-1)).toMatchObject({ amount: -2000, balanceAfter: 0 });
  });

  it('should add the same entries to detached tables, numbered after the ones there', async () => {
    await storeHistory();
    await setBalance(3000);
    const tables: Record<string, unknown[]> = Object.fromEntries(
      await Promise.all(db.tables.map(async (table) => [table.name, await table.toArray()] as const)),
    );

    service.reconcileTables(tables, 'Why');

    const stored = await reconcile();
    expect(tables['ledger']).toEqual(stored.map((entry, index) => ({ ...entry, id: index + 1 })));

    tables['users'] = [{ id: CURRENT_USER_ID, balance: 3001 }];
    service.reconcileTables(tables, 'Why');
    expect(tables['ledger'].at(-1)).toMatchObject({ id: stored.length + 1, amount: 1, balanceAfter: 3001 });
  });
});
