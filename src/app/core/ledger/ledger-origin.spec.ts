import { describe, expect, it } from 'vitest';
import {
  dailyScoreOrigin,
  dailyTaskOrigin,
  goalOrigin,
  oneOffTaskOrigin,
  pomodoroOrigin,
  withdrawalOrigin,
} from './ledger-origin';
import type { DailyTaskCompletion } from '../models/daily-task-completion.model';
import type { DailyTask } from '../models/daily-task.model';
import { DisciplineItemType } from '../models/discipline-item-type.enum';
import { EngagementType } from '../models/engagement-type.enum';
import { GOAL_STATUS } from '../models/goal.model';
import { LedgerSource } from '../models/ledger-source.enum';
import { PomodoroSessionStatus } from '../models/pomodoro-session-status.enum';
import type { PomodoroSession } from '../models/pomodoro-session.model';

describe('ledger origins', () => {
  const lateOnTheFirst = new Date(2026, 8, 1, 23, 59).getTime();
  const earlyOnTheSecond = new Date(2026, 8, 2, 0, 10).getTime();

  it('should put a goal on the local day it was completed', () => {
    const goal = {
      id: 'g',
      title: 'Learn Dexie',
      rewardValue: 1,
      status: GOAL_STATUS.COMPLETED,
      completedAt: null,
      createdAt: 0,
    };

    expect(goalOrigin(goal, lateOnTheFirst)).toEqual({
      source: LedgerSource.GOAL,
      sourceId: 'g',
      title: 'Learn Dexie',
      date: '2026-09-01',
    });
  });

  it('should put a one-off task on the local day it was completed', () => {
    const task = {
      id: 't',
      title: 'Pay the bill',
      type: DisciplineItemType.ONEOFF,
      rewardValue: 1,
      isCompleted: true,
      lastCompletedAt: null,
      createdAt: 0,
    };

    expect(oneOffTaskOrigin(task, earlyOnTheSecond)).toEqual({
      source: LedgerSource.ONE_OFF_TASK,
      sourceId: 't',
      title: 'Pay the bill',
      date: '2026-09-02',
    });
  });

  describe('of a daily task', () => {
    const completion: DailyTaskCompletion = {
      id: 'completion',
      taskId: 'run',
      difficultyId: 'hard',
      date: '2026-09-01',
      rewardEarned: 300,
      completedAt: earlyOnTheSecond,
    };
    const task: DailyTask = {
      id: 'run',
      title: 'Morning run',
      difficulties: [{ id: 'hard', name: 'Hard', baseReward: 300 }],
      createdAt: 0,
      sortOrder: 0,
      streak: 1,
      lastCompletedAt: null,
    };

    it('should name the task and the difficulty, and count on the day the completion was recorded for', () => {
      expect(dailyTaskOrigin(completion, task)).toEqual({
        source: LedgerSource.DAILY_TASK,
        sourceId: 'completion',
        title: 'Morning run (Hard)',
        date: '2026-09-01',
      });
    });

    it('should leave out a difficulty that was removed', () => {
      expect(dailyTaskOrigin(completion, { ...task, difficulties: [] }).title).toBe('Morning run');
    });

    it('should say so when the task was deleted', () => {
      expect(dailyTaskOrigin(completion, undefined).title).toBe('Deleted daily task');
    });
  });

  describe('of a pomodoro', () => {
    const session: PomodoroSession = {
      id: 'p',
      durationMinutes: 25,
      engagementType: EngagementType.WORK,
      startTime: lateOnTheFirst,
      endTime: earlyOnTheSecond,
      status: PomodoroSessionStatus.COMPLETED,
    };

    it('should name the kind and the length, and count on the day it ended', () => {
      expect(pomodoroOrigin(session)).toEqual({
        source: LedgerSource.POMODORO,
        sourceId: 'p',
        title: 'Work session, 25 min',
        date: '2026-09-02',
      });
      expect(pomodoroOrigin({ ...session, engagementType: EngagementType.STUDY }).title).toBe('Study session, 25 min');
    });

    it('should count on the day it started when no end was stored', () => {
      expect(pomodoroOrigin({ ...session, endTime: undefined }).date).toBe('2026-09-01');
    });
  });

  it('should identify a daily score by its date', () => {
    const score = { date: '2026-09-01', score: 9, rewardEarned: 100, streakAtThisDay: 1, createdAt: earlyOnTheSecond };

    expect(dailyScoreOrigin(score)).toEqual({
      source: LedgerSource.DAILY_SCORE,
      sourceId: '2026-09-01',
      title: 'Score 9/10',
      date: '2026-09-01',
    });
  });

  it('should keep the day stored on a withdrawal', () => {
    const withdrawal = { id: 'w', amount: 80, title: 'Coffee', categoryId: 'c', date: '2026-09-01', timestamp: 0 };

    expect(withdrawalOrigin(withdrawal)).toEqual({
      source: LedgerSource.WITHDRAWAL,
      sourceId: 'w',
      title: 'Coffee',
      date: '2026-09-01',
    });
  });
});
