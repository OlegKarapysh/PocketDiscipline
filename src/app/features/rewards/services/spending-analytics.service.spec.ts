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
  let mockCategories: RewardCategory[];

  beforeEach(async () => {
    mockCategories = [
      {
        id: 'cat-food',
        name: 'Food & Treats',
        color: '#ff9800',
        icon: 'fastfood',
        isDefault: true,
        isProtected: false,
        createdAt: 1000,
      },
      {
        id: 'cat-gear',
        name: 'Gear & Tech',
        color: '#2196f3',
        icon: 'devices',
        isDefault: true,
        isProtected: false,
        createdAt: 1000,
      },
    ];

    db = await openEmptyDb();
    await db.rewardCategories.bulkAdd(mockCategories);
    service = TestBed.inject(SpendingAnalyticsService);
  });

  it('should emit analytics summary via liveQuery getAnalytics stream', async () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;

    await db.withdrawals.add({
      id: 'w1',
      title: 'Snack',
      amount: 50,
      categoryId: 'cat-food',
      date: todayStr,
      timestamp: Date.now(),
    });

    const summary = await firstValueFrom(service.getAnalytics('thisMonth'));
    expect(summary.totalSpent).toBe(50);
    expect(summary.withdrawalCount).toBe(1);
    expect(summary.categoryBreakdown).toHaveLength(1);
    expect(summary.categoryBreakdown[0].categoryName).toBe('Food & Treats');
  });

  it('should accurately calculate total spend and category percentages', () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;

    const withdrawals: WithdrawalRecord[] = [
      {
        id: 'w1',
        title: 'Burger',
        amount: 300,
        categoryId: 'cat-food',
        date: todayStr,
        timestamp: Date.now(),
      },
      {
        id: 'w2',
        title: 'Headphones',
        amount: 700,
        categoryId: 'cat-gear',
        date: todayStr,
        timestamp: Date.now(),
      },
    ];

    const categoryMap = new Map<string, RewardCategory>();
    mockCategories.forEach((c) => categoryMap.set(c.id, c));

    const result = service.computeAnalytics('thisMonth', withdrawals, categoryMap);

    expect(result.totalSpent).toBe(1000);
    expect(result.withdrawalCount).toBe(2);
    expect(result.categoryBreakdown.length).toBe(2);

    const gearBreakdown = result.categoryBreakdown.find((c) => c.categoryId === 'cat-gear');
    const foodBreakdown = result.categoryBreakdown.find((c) => c.categoryId === 'cat-food');

    expect(gearBreakdown?.totalSpent).toBe(700);
    expect(gearBreakdown?.percentage).toBe(70);
    expect(foodBreakdown?.totalSpent).toBe(300);
    expect(foodBreakdown?.percentage).toBe(30);
  });

  it('should handle empty withdrawals gracefully', () => {
    const categoryMap = new Map<string, RewardCategory>();
    mockCategories.forEach((c) => categoryMap.set(c.id, c));

    const result = service.computeAnalytics('thisMonth', [], categoryMap);

    expect(result.totalSpent).toBe(0);
    expect(result.withdrawalCount).toBe(0);
    expect(result.categoryBreakdown).toEqual([]);
    expect(result.spendingTrend.length).toBeGreaterThan(0);
  });

  it('should use daily granularity and produce 30 points for last30 with amounts', () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;

    const withdrawals: WithdrawalRecord[] = [
      {
        id: 'w1',
        title: 'Daily spend',
        amount: 120,
        categoryId: 'cat-food',
        date: todayStr,
        timestamp: Date.now(),
      },
    ];

    const categoryMap = new Map<string, RewardCategory>();
    const result = service.computeAnalytics('last30', withdrawals, categoryMap);

    expect(result.granularity).toBe('daily');
    expect(result.spendingTrend.length).toBe(30);
    const todayPoint = result.spendingTrend.find((p) => p.dateOrMonth === todayStr);
    expect(todayPoint?.amount).toBe(120);
  });

  it('should use monthly granularity and produce 12 points for thisYear with monthly totals', () => {
    const year = new Date().getFullYear();
    const withdrawals: WithdrawalRecord[] = [
      {
        id: 'w1',
        title: 'January spend',
        amount: 500,
        categoryId: 'cat-gear',
        date: `${year}-01-10`,
        timestamp: 1000,
      },
      {
        id: 'w2',
        title: 'February spend',
        amount: 250,
        categoryId: 'cat-food',
        date: `${year}-02-14`,
        timestamp: 2000,
      },
    ];

    const categoryMap = new Map<string, RewardCategory>();
    const result = service.computeAnalytics('thisYear', withdrawals, categoryMap);

    expect(result.granularity).toBe('monthly');
    expect(result.spendingTrend.length).toBe(12);

    const janPoint = result.spendingTrend.find((p) => p.dateOrMonth === `${year}-01`);
    const febPoint = result.spendingTrend.find((p) => p.dateOrMonth === `${year}-02`);
    expect(janPoint?.amount).toBe(500);
    expect(febPoint?.amount).toBe(250);
  });

  it('should handle allTime period with multiple months', () => {
    const withdrawals: WithdrawalRecord[] = [
      {
        id: 'w1',
        title: 'Item 1',
        amount: 100,
        categoryId: 'cat-food',
        date: '2026-01-15',
        timestamp: 1000,
      },
      {
        id: 'w2',
        title: 'Item 2',
        amount: 250,
        categoryId: 'cat-gear',
        date: '2026-03-20',
        timestamp: 2000,
      },
    ];

    const categoryMap = new Map<string, RewardCategory>();
    mockCategories.forEach((c) => categoryMap.set(c.id, c));

    const result = service.computeAnalytics('allTime', withdrawals, categoryMap);

    expect(result.granularity).toBe('monthly');
    expect(result.totalSpent).toBe(350);
    expect(result.spendingTrend.length).toBe(2);
    expect(result.spendingTrend[0].dateOrMonth).toBe('2026-01');
    expect(result.spendingTrend[0].amount).toBe(100);
    expect(result.spendingTrend[1].dateOrMonth).toBe('2026-03');
    expect(result.spendingTrend[1].amount).toBe(250);
  });

  it('should return a single 0-amount point for current month when allTime has zero withdrawals', () => {
    const categoryMap = new Map<string, RewardCategory>();
    const result = service.computeAnalytics('allTime', [], categoryMap);

    expect(result.granularity).toBe('monthly');
    expect(result.totalSpent).toBe(0);
    expect(result.spendingTrend.length).toBe(1);
    expect(result.spendingTrend[0].amount).toBe(0);
  });

  it('should fallback to Uncategorized and default styling when category is not found in map', () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');

    const withdrawals: WithdrawalRecord[] = [
      {
        id: 'w1',
        title: 'Deleted Category Spend',
        amount: 50,
        categoryId: 'unknown-id',
        date: `${year}-${month}-${day}`,
        timestamp: Date.now(),
      },
    ];

    const result = service.computeAnalytics('thisMonth', withdrawals, new Map());

    expect(result.categoryBreakdown.length).toBe(1);
    expect(result.categoryBreakdown[0].categoryName).toBe('Uncategorized');
    expect(result.categoryBreakdown[0].color).toBe('#9e9e9e');
    expect(result.categoryBreakdown[0].icon).toBe('category');
    expect(result.categoryBreakdown[0].totalSpent).toBe(50);
    expect(result.categoryBreakdown[0].percentage).toBe(100);
  });

  it('should keep spending without a category apart from the General category', () => {
    const general: RewardCategory = {
      id: FALLBACK_CATEGORY_ID,
      name: 'General',
      color: '#6b7280',
      icon: 'category',
      isDefault: true,
      isProtected: true,
      createdAt: 0,
    };
    const spentIn = (categoryId: string, amount: number): WithdrawalRecord => ({
      id: categoryId,
      title: 'Spend',
      amount,
      categoryId,
      date: '2026-01-15',
      timestamp: 1000,
    });

    const result = service.computeAnalytics(
      'allTime',
      [spentIn(FALLBACK_CATEGORY_ID, 300), spentIn('unknown-id', 100)],
      new Map([[general.id, general]]),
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
      vi.useRealTimers();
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
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 3, 10, 0, 30));
      const spentOn = (id: string, date: string): WithdrawalRecord => ({
        id,
        title: id,
        amount: 100,
        categoryId: 'cat-food',
        date,
        timestamp: 0,
      });
      await db.withdrawals.bulkAdd([spentOn('too-old', '2026-03-11'), spentOn('first-day', '2026-03-12')]);

      const summary = await firstValueFrom(service.getAnalytics('last30'));

      expect(summary.withdrawalCount).toBe(1);
      expect(summary.spendingTrend[0]).toEqual(expect.objectContaining({ dateOrMonth: '2026-03-12', amount: 100 }));
    });
  });
});
