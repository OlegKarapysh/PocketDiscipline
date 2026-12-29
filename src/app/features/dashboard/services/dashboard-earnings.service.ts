import { Service, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { from } from 'rxjs';
import { liveQuery } from 'dexie';
import { DbService } from '../../../database/db.service';
import type { DailyEarningsRecord } from '../models/daily-earnings-record.model';
import type { MonthlyEarningsSummary } from '../models/monthly-earnings-summary.model';
import type { PeriodPreset } from '../../../shared/components/period-filter/period-preset.type';
import { getPresetDateRange } from '../../../shared/components/period-filter/preset-date-range';
import { LedgerSource } from '../../../core/models/ledger-source.enum';
import { datesInRange } from '../../../shared/charts/chart-periods';

// A source without a field moves the balance but is not an earning.
const EARNED_FIELD: Partial<Record<LedgerSource, Exclude<keyof DailyEarningsRecord, 'date' | 'totalEarned'>>> = {
  [LedgerSource.GOAL]: 'goalsEarned',
  [LedgerSource.DAILY_TASK]: 'dailyTasksEarned',
  [LedgerSource.ONE_OFF_TASK]: 'oneOffTasksEarned',
  [LedgerSource.POMODORO]: 'pomodoroEarned',
  [LedgerSource.DAILY_SCORE]: 'dailyScoresEarned',
};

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

    const entries = await this.db.ledger.where('date').between(startDate, endDate, true, true).toArray();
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

    for (const { source, date, amount } of entries) {
      const field = EARNED_FIELD[source];
      const record = dateMap.get(date);
      if (!field || !record) continue;
      record[field] += amount;
      record.totalEarned += amount;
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
}
