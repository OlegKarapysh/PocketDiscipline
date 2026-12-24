import { Service } from '@angular/core';
import { parseDateKey, toDateKey } from '../../../core/dates/date-key';
import type { WithdrawalRecord } from '../../../core/models/withdrawal.model';
import { datesInRange, formatPeriodAxisLabel } from '../../../shared/charts/chart-periods';
import { getPresetDateRange } from '../../../shared/components/period-filter/preset-date-range';
import type { AnalyticsPeriod } from '../models/analytics-period.type';
import type { SpendingTrendPoint } from '../models/spending-trend-point.model';

@Service()
export class SpendingTrendService {
  /**
   * What was spent on each day of the month or of the last 30 days, or in each month of a longer period,
   * oldest first. A day or month without spending is a point of 0, except that all time has only the
   * months with spending, or the current month when there are none.
   */
  trendFor(period: AnalyticsPeriod, withdrawals: readonly WithdrawalRecord[], now: Date): SpendingTrendPoint[] {
    switch (period) {
      case 'thisMonth': {
        const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
        // Day 0 of the next month is the last day of this one.
        const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        return this.dailyTrend(toDateKey(firstDay), toDateKey(lastDay), withdrawals);
      }
      case 'last30': {
        const { startDate, endDate } = getPresetDateRange('last30', toDateKey(now));
        return this.dailyTrend(startDate, endDate, withdrawals);
      }
      case 'thisYear': {
        const spent = this.sumBy(withdrawals, (withdrawal) => this.monthOf(withdrawal.date));
        return Array.from({ length: 12 }, (_, month) => {
          const firstDay = new Date(now.getFullYear(), month, 1);
          const key = this.monthOf(toDateKey(firstDay));
          return { dateOrMonth: key, label: this.monthName(firstDay), amount: spent.get(key) ?? 0 };
        });
      }
      case 'allTime': {
        const spent = this.sumBy(withdrawals, (withdrawal) => this.monthOf(withdrawal.date));
        const months = spent.size > 0 ? [...spent.keys()].sort() : [this.monthOf(toDateKey(now))];
        return months.map((month) => ({
          dateOrMonth: month,
          label: formatPeriodAxisLabel(`${month}-01`, 'month'),
          amount: spent.get(month) ?? 0,
        }));
      }
    }
  }

  private dailyTrend(
    startDate: string,
    endDate: string,
    withdrawals: readonly WithdrawalRecord[],
  ): SpendingTrendPoint[] {
    const spent = this.sumBy(withdrawals, (withdrawal) => withdrawal.date);
    return datesInRange(startDate, endDate).map((date) => {
      const day = parseDateKey(date);
      return {
        dateOrMonth: date,
        label: `${day.getDate()} ${this.monthName(day)}`,
        amount: spent.get(date) ?? 0,
      };
    });
  }

  private sumBy(
    withdrawals: readonly WithdrawalRecord[],
    keyOf: (withdrawal: WithdrawalRecord) => string,
  ): Map<string, number> {
    const sums = new Map<string, number>();
    for (const withdrawal of withdrawals) {
      const key = keyOf(withdrawal);
      sums.set(key, (sums.get(key) ?? 0) + withdrawal.amount);
    }
    return sums;
  }

  // Not a shared formatter: one keeps the time zone it was created in, and names the wrong month for the
  // first of a month once the device moves to another zone.
  private monthName(date: Date): string {
    return date.toLocaleDateString('en-US', { month: 'short' });
  }

  // 'YYYY-MM' of a 'YYYY-MM-DD' date.
  private monthOf(date: string): string {
    return date.slice(0, 7);
  }
}
