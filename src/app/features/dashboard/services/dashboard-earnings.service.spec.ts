import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firstValueFrom } from 'rxjs';
import { DashboardEarningsService } from './dashboard-earnings.service';
import type { DbService } from '../../../database/db.service';
import { LedgerReconciliationService } from '../../../database/ledger-reconciliation.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import type { Goal } from '../../../core/models/goal.model';
import { GOAL_STATUS } from '../../../core/models/goal.model';
import { EngagementType } from '../../../core/models/engagement-type.enum';
import type { PomodoroSession } from '../../../core/models/pomodoro-session.model';
import { PomodoroSessionStatus } from '../../../core/models/pomodoro-session-status.enum';
import type { DailyScore } from '../../../core/models/daily-score.model';
import { LedgerSource } from '../../../core/models/ledger-source.enum';
import { CURRENT_USER_ID } from '../../../core/models/user.model';
import { UserService } from '../../../core/services/user.service';
import { TaskService } from '../../tasks/services/task.service';
import type { DailyTaskCompletion } from '../../../core/models/daily-task-completion.model';

describe('DashboardEarningsService', () => {
  let service: DashboardEarningsService;
  let db: DbService;

  const sampleGoals: Goal[] = [
    {
      id: 'g1',
      title: 'Workout Goal',
      rewardValue: 2000,
      status: GOAL_STATUS.COMPLETED,
      completedAt: new Date('2026-09-02T10:00:00').getTime(),
      createdAt: 0,
    },
  ];

  const sampleScores: DailyScore[] = [
    {
      date: '2026-09-02',
      score: 10,
      rewardEarned: 500,
      streakAtThisDay: 1,
      createdAt: 0,
    },
  ];

  const sampleSessions: PomodoroSession[] = [
    {
      id: 'p1',
      durationMinutes: 25,
      engagementType: EngagementType.WORK,
      startTime: new Date('2026-09-01T15:00:00').getTime(),
      status: PomodoroSessionStatus.COMPLETED,
      rewardEarned: 250,
    },
  ];

  const sampleTaskCompletions: DailyTaskCompletion[] = [
    {
      id: 'tc1',
      taskId: 't1',
      date: '2026-09-02',
      difficultyId: 'd1',
      rewardEarned: 100,
      completedAt: 0,
    },
  ];

  const storeSessions = async (sessions: PomodoroSession[]) => {
    await db.pomodoroSessions.clear();
    await db.pomodoroSessions.bulkAdd(sessions);
  };

  // The cases store the rows an earning leaves and fill the ledger from them, as the version 13 upgrade does:
  // the figures must be the ones that used to be added up from those rows.
  const fillLedger = () =>
    db.transaction('rw', db.tables, (tx) => TestBed.inject(LedgerReconciliationService).reconcile(tx, 'Upgrade'));
  const dailyEarnings = async (startDate: string, endDate: string) => {
    await fillLedger();
    return firstValueFrom(service.getDailyEarnings(startDate, endDate));
  };
  const monthlySummary = async (year: number, month: number) => {
    await fillLedger();
    return firstValueFrom(service.getMonthlyEarningsSummary(year, month));
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    db = await openEmptyDb();
    await db.goals.bulkAdd(sampleGoals);
    await db.dailyScores.bulkAdd(sampleScores);
    await db.pomodoroSessions.bulkAdd(sampleSessions);
    await db.dailyTaskCompletions.bulkAdd(sampleTaskCompletions);
    service = TestBed.inject(DashboardEarningsService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('getPresetDateRange', () => {
    it.each([
      ['last7', '2026-08-28'],
      ['last14', '2026-08-21'],
      ['last30', '2026-08-05'],
      ['custom', '2026-08-28'],
    ] as const)('should end the %s range today and start it on %s', (preset, startDate) => {
      vi.setSystemTime(new Date(2026, 8, 3, 23, 59));

      expect(service.getPresetDateRange(preset)).toEqual({ startDate, endDate: '2026-09-03' });
    });
  });

  describe('getDailyEarnings', () => {
    it('should aggregate earnings across sources for each day in range', async () => {
      const records = await dailyEarnings('2026-09-01', '2026-09-02');

      expect(records).toEqual([
        {
          date: '2026-09-01',
          totalEarned: 250,
          goalsEarned: 0,
          dailyTasksEarned: 0,
          oneOffTasksEarned: 0,
          pomodoroEarned: 250,
          dailyScoresEarned: 0,
        },
        {
          date: '2026-09-02',
          totalEarned: 2600,
          goalsEarned: 2000,
          dailyTasksEarned: 100,
          oneOffTasksEarned: 0,
          pomodoroEarned: 0,
          dailyScoresEarned: 500,
        },
      ]);
    });

    it('credits a one-off on its local completion day and removes the credit on undo', async () => {
      const tasks = TestBed.inject(TaskService);
      vi.setSystemTime(new Date(2026, 6, 31, 23, 59));
      await tasks.addTask('Renew passport', 310);
      const [task] = await firstValueFrom(tasks.tasks$);
      const daily = () => firstValueFrom(service.getDailyEarnings('2026-07-31', '2026-08-01'));
      const monthly = () => firstValueFrom(service.getMonthlyEarningsSummary(2026, 8));
      expect((await daily()).map((day) => day.totalEarned)).toEqual([0, 0]);

      vi.setSystemTime(new Date(2026, 7, 1));
      await tasks.completeTask(task.id);
      vi.setSystemTime(new Date(2026, 8, 2));
      expect((await daily()).map((day) => day.totalEarned)).toEqual([0, 310]);
      expect(await monthly()).toMatchObject({ totalEarned: 310, averageEarnedPerDay: 10 });

      await tasks.undoCompleteTask(task.id);
      expect((await daily()).map((day) => day.totalEarned)).toEqual([0, 0]);
      expect((await monthly()).totalEarned).toBe(0);
    });

    it('should leave out withdrawals, the balance setup and adjustments', async () => {
      const users = TestBed.inject(UserService);
      vi.setSystemTime(new Date(2026, 9, 1, 12));
      const origin = { sourceId: 'x', title: 'Something', date: '2026-10-01' };
      await users.setUpBalance(5000);
      await users.addBalance(40, { ...origin, source: LedgerSource.GOAL });
      await users.spend(1000, { ...origin, source: LedgerSource.WITHDRAWAL });
      await db.users.update(CURRENT_USER_ID, { balance: 9999 });

      const [day] = await dailyEarnings('2026-10-01', '2026-10-01');

      expect(await db.ledger.filter((entry) => entry.source === LedgerSource.ADJUSTMENT).count()).toBe(1);
      expect(day.totalEarned).toBe(40);
    });

    it('should leave out activity on days outside the range', async () => {
      const records = await dailyEarnings('2026-09-02', '2026-09-02');

      expect(records).toEqual([
        {
          date: '2026-09-02',
          totalEarned: 2600,
          goalsEarned: 2000,
          dailyTasksEarned: 100,
          oneOffTasksEarned: 0,
          pomodoroEarned: 0,
          dailyScoresEarned: 500,
        },
      ]);
    });

    it('should count activity from the first moment of the range to the last', async () => {
      const start = new Date(2026, 8, 1, 0, 0, 0, 0).getTime();
      const end = new Date(2026, 8, 2, 23, 59, 59, 999).getTime();
      const goal = (id: string, completedAt: number): Goal => ({ ...sampleGoals[0], id, completedAt, rewardValue: 10 });
      const session = (id: string, endTime: number): PomodoroSession => ({
        ...sampleSessions[0],
        id,
        endTime,
        rewardEarned: 1,
      });
      await db.goals.clear();
      await db.goals.bulkAdd([
        goal('before', start - 1),
        goal('first', start),
        goal('last', end),
        goal('after', end + 1),
      ]);
      await storeSessions([
        session('before', start - 1),
        session('first', start),
        session('last', end),
        session('after', end + 1),
      ]);

      const records = await dailyEarnings('2026-09-01', '2026-09-02');

      expect(records.map((r) => [r.date, r.goalsEarned, r.pomodoroEarned])).toEqual([
        ['2026-09-01', 10, 1],
        ['2026-09-02', 10, 1],
      ]);
    });

    it('should not credit a goal that is no longer completed', async () => {
      await db.goals.update('g1', { status: GOAL_STATUS.ACTIVE });

      const records = await dailyEarnings('2026-09-01', '2026-09-02');

      expect(records.find((r) => r.date === '2026-09-02')?.goalsEarned).toBe(0);
    });

    it('should return zero earnings for days with no activity', async () => {
      const records = await dailyEarnings('2026-08-20', '2026-08-22');

      expect(records.length).toBe(3);
      for (const record of records) {
        expect(record.totalEarned).toBe(0);
        expect(record.goalsEarned).toBe(0);
        expect(record.dailyTasksEarned).toBe(0);
        expect(record.pomodoroEarned).toBe(0);
        expect(record.dailyScoresEarned).toBe(0);
      }
    });

    it('should return empty array when startDate > endDate', async () => {
      const records = await dailyEarnings('2026-09-10', '2026-09-01');
      expect(records).toEqual([]);
    });

    it('should build a record for every day of a range longer than 90 days', async () => {
      const records = await dailyEarnings('2026-01-01', '2026-12-31');
      expect(records.length).toBe(365);
      expect(records.at(-1)?.date).toBe('2026-12-31');
    });

    it('should ignore goals without completedAt and pomodoro sessions without rewardEarned', async () => {
      await db.goals.clear();
      await db.goals.add({
        id: 'g2',
        title: 'Incomplete Goal',
        rewardValue: 1000,
        status: GOAL_STATUS.COMPLETED,
        completedAt: null,
        createdAt: 0,
      });
      await storeSessions([
        {
          id: 'p2',
          durationMinutes: 25,
          engagementType: EngagementType.WORK,
          startTime: new Date('2026-09-01T15:00:00').getTime(),
          endTime: new Date('2026-09-01T15:25:00').getTime(),
          status: PomodoroSessionStatus.COMPLETED,
          rewardEarned: undefined,
        },
      ]);

      const records = await dailyEarnings('2026-09-01', '2026-09-02');
      const day1 = records.find((r) => r.date === '2026-09-01');
      expect(day1?.pomodoroEarned).toBe(0);
      expect(day1?.goalsEarned).toBe(0);
    });

    it('should credit a pomodoro to the day it ended, even when it started before the range', async () => {
      await storeSessions([
        {
          id: 'p3',
          durationMinutes: 30,
          engagementType: EngagementType.WORK,
          startTime: new Date('2026-08-31T23:50:00').getTime(),
          endTime: new Date('2026-09-01T00:20:00').getTime(),
          status: PomodoroSessionStatus.COMPLETED,
          rewardEarned: 300,
        },
      ]);

      const records = await dailyEarnings('2026-09-01', '2026-09-02');

      expect(records.find((r) => r.date === '2026-09-01')?.pomodoroEarned).toBe(300);
    });

    it('should not credit a pomodoro that ended after the range, even when it started inside it', async () => {
      await storeSessions([
        {
          id: 'p4',
          durationMinutes: 30,
          engagementType: EngagementType.WORK,
          startTime: new Date('2026-09-02T23:50:00').getTime(),
          endTime: new Date('2026-09-03T00:20:00').getTime(),
          status: PomodoroSessionStatus.COMPLETED,
          rewardEarned: 300,
        },
      ]);

      const records = await dailyEarnings('2026-09-01', '2026-09-02');

      expect(records.reduce((sum, r) => sum + r.pomodoroEarned, 0)).toBe(0);
    });

    it('should leave out pomodoros that were cancelled or are still running', async () => {
      const session = (id: string, status: PomodoroSessionStatus): PomodoroSession => ({
        id,
        durationMinutes: 25,
        engagementType: EngagementType.WORK,
        startTime: new Date('2026-09-01T15:00:00').getTime(),
        endTime: new Date('2026-09-01T15:25:00').getTime(),
        status,
        rewardEarned: 250,
      });
      await storeSessions([
        session('p5', PomodoroSessionStatus.CANCELLED),
        session('p6', PomodoroSessionStatus.ACTIVE),
      ]);

      const records = await dailyEarnings('2026-09-01', '2026-09-02');

      expect(records.reduce((sum, r) => sum + r.pomodoroEarned, 0)).toBe(0);
    });

    it('should fail rather than report zero earnings when the database cannot be read', async () => {
      vi.spyOn(db.ledger, 'where').mockImplementation(() => {
        throw new Error('IndexedDB is gone');
      });

      await expect(dailyEarnings('2026-09-01', '2026-09-02')).rejects.toThrow('IndexedDB is gone');
    });

    it('should return empty array for invalid date strings', async () => {
      const records = await dailyEarnings('invalid-date', '2026-09-02');
      expect(records).toEqual([]);
    });
  });

  describe('getMonthlyEarningsSummary', () => {
    const completedGoal = (id: string, completedAt: Date, rewardValue: number): Goal => ({
      id,
      title: 'Goal',
      rewardValue,
      status: GOAL_STATUS.COMPLETED,
      completedAt: completedAt.getTime(),
      createdAt: 0,
    });

    beforeEach(async () => {
      await Promise.all([
        db.goals.clear(),
        db.dailyScores.clear(),
        db.pomodoroSessions.clear(),
        db.dailyTaskCompletions.clear(),
      ]);
    });

    it('should calculate monthly average using elapsed days for current month', async () => {
      vi.setSystemTime(new Date(2026, 8, 10, 12));
      await db.goals.add(completedGoal('g-now', new Date(2026, 8, 1, 12), 31_000));

      const summary = await monthlySummary(2026, 9);

      expect(summary.isCurrentMonth).toBe(true);
      expect(summary.daysCount).toBe(10);
      expect(summary.averageEarnedPerDay).toBe(3100);
    });

    it('should not take the same month of another year for the current one', async () => {
      vi.setSystemTime(new Date(2026, 8, 10, 12));

      const summary = await monthlySummary(2025, 9);

      expect(summary.isCurrentMonth).toBe(false);
      expect(summary.daysCount).toBe(30);
    });

    it('should calculate monthly average using total month days for completed past month', async () => {
      vi.setSystemTime(new Date(2026, 8, 10, 12));
      await db.goals.bulkAdd([
        completedGoal('g-aug', new Date(2026, 7, 1, 12), 10_000),
        completedGoal('g-sep', new Date(2026, 8, 1, 12), 5000),
      ]);

      const summary = await monthlySummary(2026, 8);

      expect(summary.isCurrentMonth).toBe(false);
      expect(summary.daysCount).toBe(31);
      expect(summary.monthLabel).toContain('August');
      expect(summary.totalEarned).toBe(10_000);
      // 10 000 ₴ / 31 is 322.58 ₴: the average is rounded to whole hryvnias, 323 ₴.
      expect(summary.averageEarnedPerDay).toBe(323);
    });

    it('should fail rather than report a month without earnings when the database cannot be read', async () => {
      vi.spyOn(db.ledger, 'where').mockImplementation(() => {
        throw new Error('IndexedDB is gone');
      });

      await expect(monthlySummary(2026, 8)).rejects.toThrow('IndexedDB is gone');
    });

    it.each([
      ['January', 1],
      ['December', 12],
    ])('should total the activity of %s', async (name, month) => {
      vi.setSystemTime(new Date(2026, 8, 10, 12));
      await db.goals.add(completedGoal('g-1', new Date(2025, month - 1, 31, 12), 3100));

      const summary = await monthlySummary(2025, month);

      expect(summary).toEqual({
        year: 2025,
        month,
        monthLabel: `${name} 2025`,
        totalEarned: 3100,
        daysCount: 31,
        averageEarnedPerDay: 100,
        isCurrentMonth: false,
      });
    });

    it.each([
      [0, 9],
      [2026, 0],
      [2026, 13],
    ])('should show the current month without earnings for the invalid year %i, month %i', async (year, month) => {
      vi.setSystemTime(new Date(2026, 8, 10, 12));

      const summary = await monthlySummary(year, month);

      expect(summary).toMatchObject({
        year: 2026,
        month: 9,
        monthLabel: 'September 2026',
        totalEarned: 0,
        averageEarnedPerDay: 0,
      });
    });
  });
});
