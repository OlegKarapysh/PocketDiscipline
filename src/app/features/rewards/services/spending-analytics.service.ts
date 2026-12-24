import { Service, inject } from '@angular/core';
import { liveQuery } from 'dexie';
import type { Observable } from 'rxjs';
import { from } from 'rxjs';
import { DbService } from '../../../database/db.service';
import type { AnalyticsPeriod } from '../models/analytics-period.type';
import type { TrendGranularity } from '../models/trend-granularity.type';
import type { SpendingAnalyticsSummary } from '../models/spending-analytics.model';
import type { CategorySpendingBreakdown } from '../models/category-spending-breakdown.model';
import type { WithdrawalRecord } from '../../../core/models/withdrawal.model';
import type { RewardCategory } from '../../../core/models/reward-category.model';
import { toDateKey } from '../../../core/dates/date-key';
import { getPresetDateRange } from '../../../shared/components/period-filter/preset-date-range';
import { UNCATEGORIZED_LABEL } from '../constants/uncategorized-label.const';
import { SpendingTrendService } from './spending-trend.service';

const TREND_GRANULARITY: Readonly<Record<AnalyticsPeriod, TrendGranularity>> = {
  thisMonth: 'daily',
  last30: 'daily',
  thisYear: 'monthly',
  allTime: 'monthly',
};

@Service()
export class SpendingAnalyticsService {
  private readonly db = inject(DbService);
  private readonly trend = inject(SpendingTrendService);

  getAnalytics(period: AnalyticsPeriod): Observable<SpendingAnalyticsSummary> {
    return from(
      liveQuery(async () => {
        const now = new Date();
        const [withdrawals, categories] = await Promise.all([
          this.withdrawalsIn(period, toDateKey(now)),
          this.db.rewardCategories.toArray(),
        ]);
        const categoryMap = new Map(categories.map((category) => [category.id, category]));
        return this.computeAnalytics(period, withdrawals, categoryMap, now);
      }),
    );
  }

  computeAnalytics(
    period: AnalyticsPeriod,
    withdrawals: WithdrawalRecord[],
    categoryMap: Map<string, RewardCategory>,
    now: Date = new Date(),
  ): SpendingAnalyticsSummary {
    const totalSpent = withdrawals.reduce((sum, w) => sum + w.amount, 0);
    const withdrawalCount = withdrawals.length;

    const categoryTotals = new Map<string, number>();
    withdrawals.forEach((w) => {
      const current = categoryTotals.get(w.categoryId) ?? 0;
      categoryTotals.set(w.categoryId, current + w.amount);
    });

    const categoryBreakdown: CategorySpendingBreakdown[] = Array.from(categoryTotals.entries())
      .map(([categoryId, catSpent]) => {
        const category = categoryMap.get(categoryId);
        const percentage = totalSpent > 0 ? Math.round((catSpent / totalSpent) * 1000) / 10 : 0;
        return {
          categoryId,
          categoryName: category?.name ?? UNCATEGORIZED_LABEL,
          color: category?.color ?? '#9e9e9e',
          icon: category?.icon ?? 'category',
          totalSpent: catSpent,
          percentage,
        };
      })
      .sort((a, b) => b.totalSpent - a.totalSpent);

    return {
      period,
      granularity: TREND_GRANULARITY[period],
      totalSpent,
      withdrawalCount,
      categoryBreakdown,
      spendingTrend: this.trend.trendFor(period, withdrawals, now),
    };
  }

  private withdrawalsIn(period: AnalyticsPeriod, today: string): Promise<WithdrawalRecord[]> {
    const range = this.rangeOf(period, today);
    return range
      ? this.db.withdrawals.where('date').between(range.startDate, range.endDate, true, true).toArray()
      : this.db.withdrawals.toArray();
  }

  // The first and last day a period covers, or null for all time.
  private rangeOf(period: AnalyticsPeriod, today: string): { startDate: string; endDate: string } | null {
    switch (period) {
      case 'thisMonth':
        return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
      case 'last30':
        return getPresetDateRange('last30', today);
      case 'thisYear':
        return { startDate: `${today.slice(0, 4)}-01-01`, endDate: `${today.slice(0, 4)}-12-31` };
      case 'allTime':
        return null;
    }
  }
}
