import type { Type } from '@angular/core';
import { signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Observable } from 'rxjs';
import { Subject, of, throwError } from 'rxjs';
import { Dashboard } from './dashboard';
import { EarningsChart } from './components/earnings-chart/earnings-chart';
import { EarningsStats } from './components/earnings-stats/earnings-stats';
import { PeriodFilter } from '../../shared/components/period-filter/period-filter';
import { DashboardEarningsService } from './services/dashboard-earnings.service';
import { UserService } from '../../core/services/user.service';
import { ClockService } from '../../core/services/clock.service';
import { SnackBarService } from '../../shared/services/snack-bar.service';
import type { DailyEarningsRecord } from './models/daily-earnings-record.model';
import type { EarningsPeriodFilter } from './models/earnings-period-filter.model';
import type { MonthChangeEvent } from './models/month-change-event.model';
import type { MonthlyEarningsSummary } from './models/monthly-earnings-summary.model';

describe('Dashboard', () => {
  let fixture: ComponentFixture<Dashboard>;
  let earningsServiceMock: {
    getPresetDateRange: ReturnType<typeof vi.fn>;
    getDailyEarnings: ReturnType<typeof vi.fn>;
    getMonthlyEarningsSummary: ReturnType<typeof vi.fn>;
  };
  let userServiceMock: {
    user$: Observable<{ id: number; name: string; balance: number }>;
  };
  const today = signal('2026-09-02');
  let snackBarMock: { show: ReturnType<typeof vi.fn> };

  const dayRecord = (date: string, totalEarned: number): DailyEarningsRecord => ({
    date,
    totalEarned,
    goalsEarned: 0,
    dailyTasksEarned: totalEarned,
    oneOffTasksEarned: 0,
    pomodoroEarned: 0,
    dailyScoresEarned: 0,
  });
  const monthSummary = (month: number, monthLabel: string, totalEarned: number): MonthlyEarningsSummary => ({
    year: 2026,
    month,
    monthLabel,
    totalEarned,
    daysCount: 2,
    averageEarnedPerDay: totalEarned / 2,
    isCurrentMonth: month === 9,
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const child = <T>(type: Type<T>) => fixture.debugElement.query(By.directive(type));
  const filterShown = () => (child(PeriodFilter).componentInstance as PeriodFilter).filter();
  const recordsShown = () => (child(EarningsChart).componentInstance as EarningsChart).records();
  const chooseFilter = async (filter: EarningsPeriodFilter) => {
    child(PeriodFilter).triggerEventHandler('filterChange', filter);
    await fixture.whenStable();
  };
  const chooseMonth = async (month: MonthChangeEvent) => {
    child(EarningsStats).triggerEventHandler('monthChange', month);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 2, 12));
    earningsServiceMock = {
      getPresetDateRange: vi.fn().mockReturnValue({ startDate: '2026-08-27', endDate: '2026-09-02' }),
      getDailyEarnings: vi.fn().mockReturnValue(of([])),
      getMonthlyEarningsSummary: vi.fn().mockReturnValue(of(null)),
    };

    userServiceMock = {
      user$: of({ id: 1, name: 'User', balance: 1000 }),
    };
    today.set('2026-09-02');
    snackBarMock = { show: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [Dashboard],
      providers: [
        provideRouter([]),
        { provide: DashboardEarningsService, useValue: earningsServiceMock },
        { provide: UserService, useValue: userServiceMock },
        { provide: ClockService, useValue: { today } },
        { provide: SnackBarService, useValue: snackBarMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Dashboard);
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should title the page "Today" with a single page header', () => {
    const headers = element().querySelectorAll('app-page-header');
    expect(headers).toHaveLength(1);
    expect(headers[0].querySelector('h1')?.textContent.trim()).toBe('Today');
  });

  it('should show the balance', () => {
    expect(element().querySelector('app-balance-widget')?.textContent).toMatch(/1\s000/);
  });

  it('should start with the current month and the last 7 days', async () => {
    earningsServiceMock.getMonthlyEarningsSummary.mockReturnValue(of(monthSummary(9, 'September 2026', 400)));
    earningsServiceMock.getDailyEarnings.mockReturnValue(of([dayRecord('2026-09-02', 400)]));

    fixture = TestBed.createComponent(Dashboard);
    await fixture.whenStable();

    expect(earningsServiceMock.getMonthlyEarningsSummary).toHaveBeenLastCalledWith(2026, 9);
    expect(element().querySelector('app-earnings-stats')?.textContent).toContain('September 2026');
    expect(filterShown()).toEqual({ preset: 'last7', startDate: '2026-08-27', endDate: '2026-09-02' });
    expect(earningsServiceMock.getPresetDateRange).toHaveBeenLastCalledWith('last7');
    expect(earningsServiceMock.getDailyEarnings).toHaveBeenLastCalledWith('2026-08-27', '2026-09-02');
    expect(recordsShown()).toEqual([dayRecord('2026-09-02', 400)]);
  });

  it('should not report a month without earnings before the summary is read', async () => {
    const summary = new Subject<MonthlyEarningsSummary>();
    earningsServiceMock.getMonthlyEarningsSummary.mockReturnValue(summary);
    fixture = TestBed.createComponent(Dashboard);

    await fixture.whenStable();
    expect(element().querySelector('.empty-earnings-indicator')).toBeNull();
    expect(element().querySelector('app-earnings-stats app-stat-card')).toBeNull();

    summary.next(monthSummary(9, 'September 2026', 0));
    await fixture.whenStable();
    expect(element().querySelector('.empty-earnings-indicator')).not.toBeNull();
  });

  it('should show the earnings of a custom range exactly as chosen', async () => {
    earningsServiceMock.getDailyEarnings.mockReturnValue(of([dayRecord('2026-08-21', 150)]));
    const custom: EarningsPeriodFilter = { preset: 'custom', startDate: '2026-08-20', endDate: '2026-08-25' };

    await chooseFilter(custom);

    expect(filterShown()).toEqual(custom);
    expect(earningsServiceMock.getDailyEarnings).toHaveBeenLastCalledWith('2026-08-20', '2026-08-25');
    expect(recordsShown()).toEqual([dayRecord('2026-08-21', 150)]);
  });

  it('should derive a preset range from the preset', async () => {
    earningsServiceMock.getPresetDateRange.mockReturnValue({ startDate: '2026-08-20', endDate: '2026-09-02' });

    await chooseFilter({ preset: 'last14', startDate: '', endDate: '' });

    expect(earningsServiceMock.getPresetDateRange).toHaveBeenLastCalledWith('last14');
    expect(filterShown()).toEqual({ preset: 'last14', startDate: '2026-08-20', endDate: '2026-09-02' });
    expect(earningsServiceMock.getDailyEarnings).toHaveBeenLastCalledWith('2026-08-20', '2026-09-02');
  });

  it.each([
    ['no dates', '', ''],
    ['no start date', '', '2026-08-25'],
    ['no end date', '2026-08-20', ''],
  ])('should show no earnings, and read none, for a custom range with %s', async (_case, startDate, endDate) => {
    earningsServiceMock.getDailyEarnings.mockReturnValue(of([dayRecord('2026-08-21', 150)]));
    await chooseFilter({ preset: 'last14', startDate: '', endDate: '' });
    expect(recordsShown()).toHaveLength(1);
    earningsServiceMock.getDailyEarnings.mockClear();

    await chooseFilter({ preset: 'custom', startDate, endDate });

    expect(recordsShown()).toEqual([]);
    expect(earningsServiceMock.getDailyEarnings).not.toHaveBeenCalled();
  });

  it('should move a preset range and read the month summary again when the day changes', async () => {
    earningsServiceMock.getPresetDateRange.mockReturnValue({ startDate: '2026-08-28', endDate: '2026-09-03' });
    earningsServiceMock.getMonthlyEarningsSummary.mockReturnValue(of(monthSummary(9, 'September 2026', 700)));

    today.set('2026-09-03');
    await fixture.whenStable();

    expect(filterShown().endDate).toBe('2026-09-03');
    expect(earningsServiceMock.getDailyEarnings).toHaveBeenLastCalledWith('2026-08-28', '2026-09-03');
    expect(element().querySelector('app-earnings-stats')?.textContent).toContain('700');
  });

  it('should show the summary of the chosen month', async () => {
    earningsServiceMock.getMonthlyEarningsSummary.mockReturnValue(of(monthSummary(8, 'August 2026', 300)));

    await chooseMonth({ year: 2026, month: 8 });

    expect(earningsServiceMock.getMonthlyEarningsSummary).toHaveBeenLastCalledWith(2026, 8);
    expect(element().querySelector('app-earnings-stats')?.textContent).toContain('August 2026');
  });

  it('should say so and show no summary when the monthly summary cannot be read', async () => {
    earningsServiceMock.getMonthlyEarningsSummary.mockReturnValue(of(monthSummary(8, 'August 2026', 300)));
    await chooseMonth({ year: 2026, month: 8 });
    expect(element().querySelector('app-earnings-stats app-stat-card')).not.toBeNull();
    earningsServiceMock.getMonthlyEarningsSummary.mockReturnValue(throwError(() => new Error('IndexedDB error')));

    await chooseMonth({ year: 2026, month: 7 });

    expect(element().querySelector('app-earnings-stats app-stat-card')).toBeNull();
    expect(snackBarMock.show).toHaveBeenCalledWith('Could not load the monthly summary.');
  });

  it.each([
    ['fails', () => throwError(() => new Error('IndexedDB error'))],
    [
      'throws',
      () => {
        throw new Error('Synchronous service error');
      },
    ],
  ])('should say so and show no earnings when reading the daily earnings %s', async (_case, read) => {
    earningsServiceMock.getDailyEarnings.mockImplementation(read);

    await chooseFilter({ preset: 'last14', startDate: '', endDate: '' });

    expect(recordsShown()).toBeUndefined();
    expect(snackBarMock.show).toHaveBeenCalledWith('Could not load your earnings.');
  });
});
