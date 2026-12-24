import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WithdrawalRecord } from '../../../core/models/withdrawal.model';
import { SpendingTrendService } from './spending-trend.service';

describe('SpendingTrendService', () => {
  const now = new Date(2026, 1, 10, 12);
  let service: SpendingTrendService;

  const spent = (date: string, amount: number): WithdrawalRecord => ({
    id: `${date}-${amount}`,
    title: 'Coffee',
    amount,
    categoryId: 'food',
    date,
    timestamp: 0,
  });

  beforeEach(() => {
    service = TestBed.inject(SpendingTrendService);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('covers every day of the current month, adding up what was spent on one day', () => {
    const trend = service.trendFor('thisMonth', [spent('2026-02-03', 40), spent('2026-02-03', 60)], now);

    expect(trend).toHaveLength(28);
    expect(trend[0]).toEqual({ dateOrMonth: '2026-02-01', label: '1 Feb', amount: 0 });
    expect(trend[2]).toEqual({ dateOrMonth: '2026-02-03', label: '3 Feb', amount: 100 });
    expect(trend[27]).toEqual({ dateOrMonth: '2026-02-28', label: '28 Feb', amount: 0 });
  });

  it('covers the 30 days that end today', () => {
    const trend = service.trendFor('last30', [spent('2026-01-12', 5)], now);

    expect(trend).toHaveLength(30);
    expect(trend[0]).toEqual({ dateOrMonth: '2026-01-12', label: '12 Jan', amount: 5 });
    expect(trend[29]).toEqual({ dateOrMonth: '2026-02-10', label: '10 Feb', amount: 0 });
  });

  it('covers every month of the current year', () => {
    const trend = service.trendFor('thisYear', [spent('2026-01-12', 5), spent('2026-01-20', 7)], now);

    expect(trend).toHaveLength(12);
    expect(trend[0]).toEqual({ dateOrMonth: '2026-01', label: 'Jan', amount: 12 });
    expect(trend[11]).toEqual({ dateOrMonth: '2026-12', label: 'Dec', amount: 0 });
  });

  it('covers only the months with spending for all time, oldest first', () => {
    const trend = service.trendFor('allTime', [spent('2026-01-12', 5), spent('2025-09-20', 7)], now);

    expect(trend).toEqual([
      { dateOrMonth: '2025-09', label: "Sep '25", amount: 7 },
      { dateOrMonth: '2026-01', label: "Jan '26", amount: 5 },
    ]);
  });

  it('shows the current month for all time when nothing was ever spent', () => {
    expect(service.trendFor('allTime', [], now)).toEqual([{ dateOrMonth: '2026-02', label: "Feb '26", amount: 0 }]);
  });

  it('names the first of a month correctly after the device moves to a zone further east', () => {
    vi.stubEnv('TZ', 'Europe/Kyiv');
    service.trendFor('thisMonth', [], new Date(2026, 1, 10, 12));

    vi.stubEnv('TZ', 'Pacific/Auckland');
    const trend = service.trendFor('thisMonth', [], new Date(2026, 1, 10, 12));

    expect(trend[0].label).toBe('1 Feb');
  });
});
