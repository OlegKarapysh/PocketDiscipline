import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { firstValueFrom } from 'rxjs';
import { SpendingAnalyticsService } from './spending-analytics.service';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import type { WithdrawalRecord } from '../../../core/models/withdrawal.model';
import type { RewardCategory } from '../../../core/models/reward-category.model';
import { FALLBACK_CATEGORY_ID } from '../../../core/constants/initial-reward-categories.const';

describe('SpendingAnalyticsService', () => {
  let service: SpendingAnalyticsService;
  let db: DbService;

  const now = new Date(2026, 8, 10, 12);
  const category = (id: string, name: string, color: string, icon: string): RewardCategory => ({
    id,
    name,
    color,
    icon,
    isDefault: true,
    isProtected: false,
    createdAt: 1000,
  });
  const food = category('cat-food', 'Food & Treats', '#ff9800', 'fastfood');
  const gear = category('cat-gear', 'Gear & Tech', '#2196f3', 'devices');
  const categories = new Map([food, gear].map((c) => [c.id, c]));
  const spent = (date: string, amount: number, categoryId = 'cat-food'): WithdrawalRecord => ({
    id: `${date}-${categoryId}`,
    title: 'Spend',
    amount,
    categoryId,
    date,
    timestamp: 0,
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    db = await openEmptyDb();
    await db.rewardCategories.bulkAdd([food, gear]);
    service = TestBed.inject(SpendingAnalyticsService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['thisMonth', ['2026-09-01', '2026-09-10']],
    ['last30', ['2026-08-12', '2026-08-31', '2026-09-01', '2026-09-10']],
    ['thisYear', ['2026-01-01', '2026-08-11', '2026-08-12', '2026-08-31', '2026-09-01', '2026-09-10']],
    ['allTime', ['2025-12-31', '2026-01-01', '2026-08-11', '2026-08-12', '2026-08-31', '2026-09-01', '2026-09-10']],
  ] as const)('should count the withdrawals of %s only', async (period, counted) => {
    const dates = ['2025-12-31', '2026-01-01', '2026-08-11', '2026-08-12', '2026-08-31', '2026-09-01', '2026-09-10'];
    // Each amount is its own binary digit, so the total tells exactly which withdrawals were counted.
    const amountOn = (date: string) => 2 ** dates.indexOf(date);
    await db.withdrawals.bulkAdd(dates.map((date) => spent(date, amountOn(date))));

    const summary = await firstValueFrom(service.getAnalytics(period));

    expect(summary.withdrawalCount).toBe(counted.length);
    expect(summary.totalSpent).toBe(counted.reduce((sum, date) => sum + amountOn(date), 0));
    expect(summary.categoryBreakdown.map((c) => c.categoryName)).toEqual(['Food & Treats']);
  });

  it('should break the total down by category, the largest first', () => {
    const result = service.computeAnalytics(
      'thisMonth',
      [spent('2026-09-01', 100), spent('2026-09-02', 667, 'cat-gear'), spent('2026-09-03', 233)],
      categories,
      now,
    );

    expect(result.totalSpent).toBe(1000);
    expect(result.withdrawalCount).toBe(3);
    expect(result.categoryBreakdown).toEqual([
      {
        categoryId: 'cat-gear',
        categoryName: 'Gear & Tech',
        color: '#2196f3',
        icon: 'devices',
        totalSpent: 667,
        percentage: 66.7,
      },
      {
        categoryId: 'cat-food',
        categoryName: 'Food & Treats',
        color: '#ff9800',
        icon: 'fastfood',
        totalSpent: 333,
        percentage: 33.3,
      },
    ]);
  });

  it('should report no spending, with a trend of zeros, when nothing was withdrawn', () => {
    const result = service.computeAnalytics('thisMonth', [], categories, now);

    expect(result.totalSpent).toBe(0);
    expect(result.withdrawalCount).toBe(0);
    expect(result.categoryBreakdown).toEqual([]);
    expect(result.spendingTrend.map((point) => point.amount)).toEqual(Array(30).fill(0));
  });

  it.each([
    ['thisMonth', 'daily', '2026-09-10'],
    ['last30', 'daily', '2026-09-10'],
    ['thisYear', 'monthly', '2026-09'],
    ['allTime', 'monthly', '2026-09'],
  ] as const)('should chart %s with a %s trend', (period, granularity, key) => {
    const result = service.computeAnalytics(period, [spent('2026-09-10', 120)], categories, now);

    expect(result.granularity).toBe(granularity);
    expect(result.spendingTrend.filter((point) => point.amount > 0)).toEqual([
      expect.objectContaining({ dateOrMonth: key, amount: 120 }),
    ]);
  });

  it('should call spending in a category that no longer exists "Uncategorized"', () => {
    const result = service.computeAnalytics('thisMonth', [spent('2026-09-10', 50, 'unknown-id')], new Map(), now);

    expect(result.categoryBreakdown).toEqual([
      {
        categoryId: 'unknown-id',
        categoryName: 'Uncategorized',
        color: '#9e9e9e',
        icon: 'category',
        totalSpent: 50,
        percentage: 100,
      },
    ]);
  });

  it('should keep spending without a category apart from the General category', () => {
    const general = category(FALLBACK_CATEGORY_ID, 'General', '#6b7280', 'category');

    const result = service.computeAnalytics(
      'allTime',
      [spent('2026-01-15', 300, FALLBACK_CATEGORY_ID), spent('2026-01-15', 100, 'unknown-id')],
      new Map([[general.id, general]]),
      now,
    );

    expect(result.categoryBreakdown.map((c) => [c.categoryName, c.totalSpent])).toEqual([
      ['General', 300],
      ['Uncategorized', 100],
    ]);
  });

  // Kyiv moves its clocks forward on 29 March 2026, so that day is 23 hours long.
  describe('across the spring DST change', () => {
    beforeEach(() => {
      vi.stubEnv('TZ', 'Europe/Kyiv');
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('should chart each of the last 30 calendar days exactly once', () => {
      const now = new Date(2026, 3, 10, 0, 30);

      const result = service.computeAnalytics('last30', [], new Map(), now);

      const expected = Array.from({ length: 30 }, (_, i) => {
        const day = new Date(2026, 2, 12 + i);
        return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      });
      expect(result.spendingTrend.map((p) => p.dateOrMonth)).toEqual(expected);
    });

    it('should count only withdrawals from the last 30 calendar days', async () => {
      vi.setSystemTime(new Date(2026, 3, 10, 0, 30));
      await db.withdrawals.bulkAdd([spent('2026-03-11', 100), spent('2026-03-12', 100)]);

      const summary = await firstValueFrom(service.getAnalytics('last30'));

      expect(summary.withdrawalCount).toBe(1);
      expect(summary.spendingTrend[0]).toEqual(expect.objectContaining({ dateOrMonth: '2026-03-12', amount: 100 }));
    });
  });
});
