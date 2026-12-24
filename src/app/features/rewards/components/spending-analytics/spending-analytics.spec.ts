import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import { MatSnackBar } from '@angular/material/snack-bar';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';
import { ClockService } from '../../../../core/services/clock.service';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SpendingAnalytics } from './spending-analytics';
import { SpendingAnalyticsService } from '../../services/spending-analytics.service';
import type { SpendingAnalyticsSummary } from '../../models/spending-analytics.model';

describe('SpendingAnalytics', () => {
  let fixture: ComponentFixture<SpendingAnalytics>;

  let mockSummaryWithData: SpendingAnalyticsSummary;
  let mockEmptySummary: SpendingAnalyticsSummary;

  let mockAnalyticsService: {
    getAnalytics: ReturnType<typeof vi.fn>;
  };
  let snackBarMock: { open: ReturnType<typeof vi.fn> };
  const today = signal('2026-09-30');

  const element = () => fixture.nativeElement as HTMLElement;
  const statCard = (label: string) =>
    Array.from(element().querySelectorAll('app-stat-card')).find((card) => card.textContent.includes(label))!;
  const open = async () => {
    fixture = TestBed.createComponent(SpendingAnalytics);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    mockSummaryWithData = {
      period: 'thisMonth',
      granularity: 'daily',
      totalSpent: 1000,
      withdrawalCount: 4,
      categoryBreakdown: [
        {
          categoryId: 'cat-food',
          categoryName: 'Food & Treats',
          color: '#ff9800',
          icon: 'fastfood',
          totalSpent: 700,
          percentage: 70,
        },
        {
          categoryId: 'cat-books',
          categoryName: 'Books & Learning',
          color: '#2196f3',
          icon: 'menu_book',
          totalSpent: 300,
          percentage: 30,
        },
      ],
      spendingTrend: [
        { dateOrMonth: '2026-09-01', label: '1 Sep', amount: 300 },
        { dateOrMonth: '2026-09-02', label: '2 Sep', amount: 700 },
      ],
    };

    mockEmptySummary = {
      period: 'thisMonth',
      granularity: 'daily',
      totalSpent: 0,
      withdrawalCount: 0,
      categoryBreakdown: [],
      spendingTrend: [],
    };

    snackBarMock = { open: vi.fn(fakeSnackBarRef) };
    today.set('2026-09-30');
    mockAnalyticsService = {
      getAnalytics: vi.fn().mockReturnValue(of(mockSummaryWithData)),
    };

    await TestBed.configureTestingModule({
      imports: [SpendingAnalytics],
      providers: [
        { provide: SpendingAnalyticsService, useValue: mockAnalyticsService },
        { provide: ClockService, useValue: { today } },
        { provide: MatSnackBar, useValue: snackBarMock },
      ],
    }).compileComponents();
  });

  it('should show the figures and charts of this month at first', async () => {
    await open();

    expect(mockAnalyticsService.getAnalytics).toHaveBeenCalledWith('thisMonth');
    expect(statCard('Total spent').textContent).toMatch(/1\s000\s*₴/);
    expect(statCard('Withdrawals').textContent).toContain('4');
    expect(statCard('Top category').textContent).toContain('Food & Treats');
    expect(statCard('Top category').textContent).toContain('70% of spending');
    expect(statCard('Average per spend').textContent).toMatch(/250\s*₴/);
    expect(element().querySelector('app-spending-donut-chart')).not.toBeNull();
    expect(element().querySelector('app-spending-trend-chart')).not.toBeNull();
    expect(element().querySelector('app-empty-state')).toBeNull();
  });

  it('should round the average spend to whole hryvnias', async () => {
    // 10 ₴ over four withdrawals is 2.50 ₴, shown as 3 ₴.
    mockAnalyticsService.getAnalytics.mockReturnValue(of({ ...mockSummaryWithData, totalSpent: 10 }));

    await open();

    expect(statCard('Average per spend').textContent).toMatch(/(?<!\d)3\s*₴/);
  });

  it.each([
    ['daily', 'Daily spending'],
    ['monthly', 'Monthly spending'],
  ] as const)('should say that a %s trend shows "%s"', async (granularity, subtitle) => {
    mockAnalyticsService.getAnalytics.mockReturnValue(of({ ...mockSummaryWithData, granularity }));

    await open();

    expect(Array.from(element().querySelectorAll('.chart-subtitle'), (text) => text.textContent)).toEqual([
      'Withdrawals by category',
      subtitle,
    ]);
  });

  it('should show no figures and no empty state before the first read arrives', async () => {
    const analytics = new Subject<SpendingAnalyticsSummary>();
    mockAnalyticsService.getAnalytics.mockReturnValue(analytics);

    await open();
    expect(element().querySelector('app-stat-card')).toBeNull();
    expect(element().querySelector('app-empty-state')).toBeNull();

    analytics.next(mockEmptySummary);
    await fixture.whenStable();
    expect(element().querySelector('app-empty-state')).not.toBeNull();
  });

  it('should show zeros and no charts for a period without spending', async () => {
    mockAnalyticsService.getAnalytics.mockReturnValue(of(mockEmptySummary));

    await open();

    expect(element().querySelector('app-empty-state')?.textContent).toContain('No spending data in this period');
    expect(statCard('Top category').textContent).toContain('None');
    expect(statCard('Average per spend').textContent).toMatch(/(?<!\d)0\s*₴/);
    expect(element().querySelector('app-spending-donut-chart, app-spending-trend-chart')).toBeNull();
  });

  it.each([
    ['Last 30 days', 'last30'],
    ['This year', 'thisYear'],
    ['All time', 'allTime'],
  ])('should show %s on request', async (label, period) => {
    await open();
    mockAnalyticsService.getAnalytics.mockReturnValue(of(mockEmptySummary));

    Array.from(element().querySelectorAll<HTMLButtonElement>('app-segmented-control button'))
      .find((option) => option.textContent.trim() === label)!
      .click();
    await fixture.whenStable();

    expect(mockAnalyticsService.getAnalytics).toHaveBeenLastCalledWith(period);
    expect(element().querySelector('app-empty-state')).not.toBeNull();
  });

  it('should show the figures of the new day when the day changes', async () => {
    await open();
    mockAnalyticsService.getAnalytics.mockReturnValue(of(mockEmptySummary));

    today.set('2026-10-01');
    await fixture.whenStable();

    expect(mockAnalyticsService.getAnalytics).toHaveBeenLastCalledWith('thisMonth');
    expect(element().querySelector('app-empty-state')).not.toBeNull();
  });

  it('should report a failed analytics query instead of breaking the view', async () => {
    mockAnalyticsService.getAnalytics.mockReturnValue(throwError(() => new Error('Database connection lost')));

    await open();

    expect(element().querySelector('app-empty-state, app-stat-card')).toBeNull();
    expect(element().querySelector('app-segmented-control')).not.toBeNull();
    expect(snackBarMock.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
  });
});
