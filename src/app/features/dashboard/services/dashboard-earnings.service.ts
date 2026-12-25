import { Service, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { from } from 'rxjs';
import { liveQuery } from 'dexie';
import { DbService } from '../../../database/db.service';
import type { DailyEarningsRecord } from '../models/daily-earnings-record.model';
import type { MonthlyEarningsSummary } from '../models/monthly-earnings-summary.model';
import type { PeriodPreset } from '../../../shared/components/period-filter/period-preset.type';
import { getPresetDateRange } from '../../../shared/components/period-filter/preset-date-range';
import type { Goal } from '../../../core/models/goal.model';
import { GOAL_STATUS } from '../../../core/models/goal.model';
import type { PomodoroSession } from '../../../core/models/pomodoro-session.model';
import { creditedAt } from '../../../core/models/pomodoro-session.model';
import { PomodoroSessionStatus } from '../../../core/models/pomodoro-session-status.enum';
import { parseDateKey, toDateKey } from '../../../core/dates/date-key';
import { datesInRange } from '../../../shared/charts/chart-periods';

@Service()
export class DashboardEarningsService {
  private readonly db = inject(DbService);

  getPresetDateRange(preset: PeriodPreset): { startDate: string; endDate: string } {
    return getPresetDateRange(preset);
  }

  getDailyEarnings(startDate: string, endDate: string): Observable<DailyEarningsRecord[]> {
    return from(liveQuery(() => this.calculateDailyEarnings(startDate, endDate)));
  }

  getMonthlyEarningsSummary(year: number, month: number): Observable<MonthlyEarningsSummary> {
    return from(liveQuery(() => this.calculateMonthlyEarningsSummary(year, month)));
  }

  private async calculateDailyEarnings(startDate: string, endDate: string): Promise<DailyEarningsRecord[]> {
    const dates = datesInRange(startDate, endDate);
    if (dates.length === 0) {
      return [];
    }

    const [completedGoalsInRange, scoresInRange, completedSessionsInRange, taskCompletionsInRange, tasks] =
      await Promise.all([
        this.getCompletedGoalsInRange(startDate, endDate),
        this.db.dailyScores.where('date').between(startDate, endDate, true, true).toArray(),
        this.getCompletedPomodoroSessionsInRange(startDate, endDate),
        this.db.dailyTaskCompletions.where('date').between(startDate, endDate, true, true).toArray(),
        // lastCompletedAt has no index. All rows on the One-off tab, including legacy tasks, use this completion rule.
        this.db.tasks.toArray(),
      ]);

    const dateMap = new Map<string, DailyEarningsRecord>();

    for (const date of dates) {
      dateMap.set(date, {
        date,
        totalEarned: 0,
        goalsEarned: 0,
        dailyTasksEarned: 0,
        oneOffTasksEarned: 0,
        pomodoroEarned: 0,
        dailyScoresEarned: 0,
      });
    }

    for (const goal of completedGoalsInRange) {
      if (goal.completedAt) {
        const dateStr = toDateKey(new Date(goal.completedAt));
        const record = dateMap.get(dateStr);
        if (record) {
          record.goalsEarned += goal.rewardValue;
          record.totalEarned += goal.rewardValue;
        }
      }
    }

    for (const score of scoresInRange) {
      const record = dateMap.get(score.date);
      if (record) {
        record.dailyScoresEarned += score.rewardEarned;
        record.totalEarned += score.rewardEarned;
      }
    }

    for (const session of completedSessionsInRange) {
      const dateStr = toDateKey(new Date(creditedAt(session)));
      const record = dateMap.get(dateStr);
      if (record && session.rewardEarned) {
        record.pomodoroEarned += session.rewardEarned;
        record.totalEarned += session.rewardEarned;
      }
    }

    for (const taskComp of taskCompletionsInRange) {
      const record = dateMap.get(taskComp.date);
      if (record) {
        record.dailyTasksEarned += taskComp.rewardEarned;
        record.totalEarned += taskComp.rewardEarned;
      }
    }

    for (const task of tasks) {
      if (!task.isCompleted || task.lastCompletedAt === null) continue;
      const record = dateMap.get(toDateKey(new Date(task.lastCompletedAt)));
      if (record) {
        record.oneOffTasksEarned += task.rewardValue;
        record.totalEarned += task.rewardValue;
      }
    }

    return Array.from(dateMap.values());
  }

  private async calculateMonthlyEarningsSummary(year: number, month: number): Promise<MonthlyEarningsSummary> {
    if (!year || !month || month < 1 || month > 12) {
      return this.getFallbackMonthlySummary(year, month);
    }

    const formattedMonth = String(month).padStart(2, '0');
    // Day 0 of the next month is the last day of this one.
    const totalDaysInMonth = new Date(year, month, 0).getDate();
    const startDate = `${year}-${formattedMonth}-01`;
    const endDate = `${year}-${formattedMonth}-${String(totalDaysInMonth).padStart(2, '0')}`;

    const dateForLabel = new Date(year, month - 1, 1);
    const monthLabel = dateForLabel.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

    const dailyRecords = await this.calculateDailyEarnings(startDate, endDate);
    const totalEarned = dailyRecords.reduce((sum, r) => sum + r.totalEarned, 0);

    const now = new Date();
    const isCurrentMonth = now.getFullYear() === year && now.getMonth() + 1 === month;

    let daysCount = totalDaysInMonth;
    if (isCurrentMonth) {
      daysCount = Math.max(now.getDate(), 1);
    }

    const averageEarnedPerDay = daysCount > 0 ? Math.round(totalEarned / daysCount) : 0;

    return {
      year,
      month,
      monthLabel,
      totalEarned,
      daysCount,
      averageEarnedPerDay,
      isCurrentMonth,
    };
  }

  private async getCompletedGoalsInRange(startDate: string, endDate: string): Promise<Goal[]> {
    const [startTimestamp, endTimestamp] = this.toTimestampRange(startDate, endDate);

    if (isNaN(startTimestamp) || isNaN(endTimestamp)) {
      return [];
    }

    const goals = await this.db.goals.where('completedAt').between(startTimestamp, endTimestamp, true, true).toArray();

    return goals.filter((goal) => goal.status === GOAL_STATUS.COMPLETED);
  }

  private async getCompletedPomodoroSessionsInRange(startDate: string, endDate: string): Promise<PomodoroSession[]> {
    const [startTimestamp, endTimestamp] = this.toTimestampRange(startDate, endDate);

    if (isNaN(startTimestamp) || isNaN(endTimestamp)) {
      return [];
    }

    // `endTime` is not indexed, so the range is applied in memory to the completed sessions.
    const sessions = await this.db.pomodoroSessions.where('status').equals(PomodoroSessionStatus.COMPLETED).toArray();

    return sessions.filter((session) => {
      const timestamp = creditedAt(session);
      return timestamp >= startTimestamp && timestamp <= endTimestamp;
    });
  }

  private getFallbackMonthlySummary(year: number, month: number): MonthlyEarningsSummary {
    const validYear = !year || isNaN(year) || year <= 0 ? new Date().getFullYear() : year;
    const validMonth = !month || isNaN(month) || month < 1 || month > 12 ? new Date().getMonth() + 1 : month;
    const dateForLabel = new Date(validYear, validMonth - 1, 1);
    const monthLabel = dateForLabel.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const totalDaysInMonth = new Date(validYear, validMonth, 0).getDate() || 30;

    return {
      year: validYear,
      month: validMonth,
      monthLabel,
      totalEarned: 0,
      daysCount: totalDaysInMonth,
      averageEarnedPerDay: 0,
      isCurrentMonth: false,
    };
  }

  private toTimestampRange(startDate: string, endDate: string): [number, number] {
    return [parseDateKey(startDate).getTime(), parseDateKey(endDate).setHours(23, 59, 59, 999)];
  }
}
