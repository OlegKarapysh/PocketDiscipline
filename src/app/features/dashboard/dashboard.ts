import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatIconModule } from '@angular/material/icon';
import { NEW_ITEM_QUERY_PARAM } from '../../shared/constants/new-item-query-param.const';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { defer, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { BalanceWidget } from './components/balance-widget/balance-widget';
import { EarningsChart } from './components/earnings-chart/earnings-chart';
import { EarningsStats } from './components/earnings-stats/earnings-stats';
import { PageHeader } from '../../shared/components/page-header/page-header';
import { PeriodFilter } from '../../shared/components/period-filter/period-filter';
import { DashboardEarningsService } from './services/dashboard-earnings.service';
import { ClockService } from '../../core/services/clock.service';
import { SnackBarService } from '../../shared/services/snack-bar.service';
import type { EarningsPeriodFilter } from './models/earnings-period-filter.model';
import type { MonthChangeEvent } from './models/month-change-event.model';

@Component({
  selector: 'app-dashboard',
  imports: [
    BalanceWidget,
    EarningsChart,
    EarningsStats,
    PageHeader,
    PeriodFilter,
    RouterLink,
    MatButtonModule,
    MatMenuModule,
    MatIconModule,
  ],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard {
  private readonly earningsService = inject(DashboardEarningsService);
  private readonly clock = inject(ClockService);
  private readonly snackBar = inject(SnackBarService);

  readonly newTaskParams = { [NEW_ITEM_QUERY_PARAM]: 1 };

  private readonly selectedFilter = signal<EarningsPeriodFilter>({ preset: 'last7', startDate: '', endDate: '' });

  readonly currentFilter = computed<EarningsPeriodFilter>(() => {
    const filter = this.selectedFilter();
    if (filter.preset === 'custom') return filter;

    // A preset range ends today, so it moves with the calendar day.
    this.clock.today();
    return { preset: filter.preset, ...this.earningsService.getPresetDateRange(filter.preset) };
  });

  readonly selectedMonth = signal<MonthChangeEvent>({
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
  });

  // The current month's summary averages over the days elapsed so far, so a new day re-queries it.
  private readonly monthQuery = computed(() => ({ ...this.selectedMonth(), today: this.clock.today() }));

  readonly dailyEarnings = toSignal(
    toObservable(this.currentFilter).pipe(
      switchMap((filter) => {
        if (!filter.startDate || !filter.endDate) {
          return of([]);
        }
        return defer(() => this.earningsService.getDailyEarnings(filter.startDate, filter.endDate)).pipe(
          catchError(() => {
            this.snackBar.show('Could not load your earnings.');
            return of(undefined);
          }),
        );
      }),
    ),
  );

  readonly monthlySummary = toSignal(
    toObservable(this.monthQuery).pipe(
      switchMap(({ year, month }) => {
        if (!year || !month) {
          return of(undefined);
        }
        return defer(() => this.earningsService.getMonthlyEarningsSummary(year, month)).pipe(
          catchError(() => {
            this.snackBar.show('Could not load the monthly summary.');
            return of(undefined);
          }),
        );
      }),
    ),
  );

  onFilterChange(filter: EarningsPeriodFilter): void {
    this.selectedFilter.set(filter);
  }

  onMonthChange(event: MonthChangeEvent): void {
    this.selectedMonth.set(event);
  }
}
