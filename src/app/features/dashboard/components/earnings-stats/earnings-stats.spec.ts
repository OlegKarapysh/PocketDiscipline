import { signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EarningsStats } from './earnings-stats';
import { ClockService } from '../../../../core/services/clock.service';
import type { MonthlyEarningsSummary } from '../../models/monthly-earnings-summary.model';
import type { MonthChangeEvent } from '../../models/month-change-event.model';

describe('EarningsStats', () => {
  let fixture: ComponentFixture<EarningsStats>;
  let changes: MonthChangeEvent[];
  const today = signal('');

  const monthButton = (label: 'Previous month' | 'Next month') =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const goTo = (label: 'Previous month' | 'Next month') => {
    monthButton(label).click();
    fixture.detectChanges();
  };
  // The component opens on the month of the given day.
  const openOn = (year: number, month: number, day: number) => {
    vi.setSystemTime(new Date(year, month - 1, day, 12));
    today.set([year, month, day].map((part) => String(part).padStart(2, '0')).join('-'));
    fixture = TestBed.createComponent(EarningsStats);
    changes = [];
    fixture.componentInstance.monthChange.subscribe((change) => changes.push(change));
    fixture.detectChanges();
  };

  const mockSummary: MonthlyEarningsSummary = {
    year: 2026,
    month: 9,
    monthLabel: 'September 2026',
    totalEarned: 3000,
    daysCount: 2,
    averageEarnedPerDay: 1500,
    isCurrentMonth: true,
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await TestBed.configureTestingModule({
      imports: [EarningsStats],
      providers: [{ provide: ClockService, useValue: { today } }],
    }).compileComponents();

    openOn(2026, 9, 15);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should display monthly summary details', () => {
    fixture.componentRef.setInput('summary', mockSummary);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('September 2026');
    const [average, total] = Array.from(compiled.querySelectorAll('app-stat-card'));
    expect(average.textContent).toContain('Daily average');
    expect(average.querySelector('app-amount')?.textContent).toBe(`${(1500).toLocaleString('uk-UA')}₴/day`);
    expect(average.textContent).toContain('Based on 2 elapsed days');
    expect(total.textContent).toContain('Total earned');
    expect(total.querySelector('app-amount')?.textContent).toBe(`${(3000).toLocaleString('uk-UA')}₴`);
  });

  it('should emit each earlier month as the user goes back, across the start of a year', () => {
    openOn(2026, 2, 15);

    goTo('Previous month');
    goTo('Previous month');

    expect(changes).toEqual([
      { year: 2026, month: 1 },
      { year: 2025, month: 12 },
    ]);
  });

  it('should emit each later month as the user comes back, across the end of a year', () => {
    openOn(2026, 2, 15);
    for (let i = 0; i < 3; i++) goTo('Previous month');
    changes = [];

    for (let i = 0; i < 3; i++) goTo('Next month');

    expect(changes).toEqual([
      { year: 2025, month: 12 },
      { year: 2026, month: 1 },
      { year: 2026, month: 2 },
    ]);
  });

  it('should not go past the current month', () => {
    expect(monthButton('Next month').disabled).toBe(true);

    goTo('Previous month');
    expect(monthButton('Next month').disabled).toBe(false);

    goTo('Next month');
    expect(monthButton('Next month').disabled).toBe(true);
  });

  it('should display friendly empty earnings indicator when totalEarned is 0', () => {
    const zeroSummary: MonthlyEarningsSummary = {
      year: 2026,
      month: 8,
      monthLabel: 'August 2026',
      totalEarned: 0,
      daysCount: 31,
      averageEarnedPerDay: 0,
      isCurrentMonth: false,
    };

    fixture.componentRef.setInput('summary', zeroSummary);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const emptyIndicator = compiled.querySelector('.empty-earnings-indicator');
    expect(emptyIndicator?.textContent).toContain('No earnings recorded for this month');
    expect(compiled.textContent).toContain('Based on 31 calendar days');
  });

  it('should not display empty earnings indicator when totalEarned is greater than 0', () => {
    fixture.componentRef.setInput('summary', mockSummary);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('.empty-earnings-indicator')).toBeNull();
  });

  it('should show no figures and no "no earnings" badge before the summary is read', () => {
    fixture.componentRef.setInput('summary', undefined);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-stat-card')).toBeNull();
    expect(compiled.querySelector('.empty-earnings-indicator')).toBeNull();
  });

  it('should allow moving to the next month once the calendar reaches it', () => {
    openOn(2026, 9, 30);
    expect(monthButton('Next month').disabled).toBe(true);

    today.set('2026-10-01');
    fixture.detectChanges();

    expect(monthButton('Next month').disabled).toBe(false);
  });
});
