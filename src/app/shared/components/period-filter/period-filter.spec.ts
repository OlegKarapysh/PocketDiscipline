import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { MatDateRangeInput } from '@angular/material/datepicker';
import { MatDateRangeInputHarness } from '@angular/material/datepicker/testing';
import { By } from '@angular/platform-browser';
import { beforeEach, describe, expect, it } from 'vitest';
import { PeriodFilter } from './period-filter';
import type { PeriodFilterValue } from './period-filter-value.model';
import { ClockService } from '../../../core/services/clock.service';
import { formatPeriodLabel, getPresetDateRange } from './preset-date-range';

describe('PeriodFilter', () => {
  let fixture: ComponentFixture<PeriodFilter>;
  let loader: HarnessLoader;
  let emitted: PeriodFilterValue[];
  const today = signal('2026-09-02');

  const options = () =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('app-segmented-control button'),
    );
  const choose = async (label: string) => {
    options()
      .find((option) => option.textContent.trim() === label)!
      .click();
    await fixture.whenStable();
  };
  const chosen = () =>
    options()
      .filter(
        (option) => option.getAttribute('aria-pressed') === 'true' || option.getAttribute('aria-checked') === 'true',
      )
      .map((option) => option.textContent.trim());
  const rangeInput = () => loader.getHarnessOrNull(MatDateRangeInputHarness);
  const enterRange = async (start: string, end: string) => {
    const range = (await rangeInput())!;
    await (await range.getStartInput()).setValue(start);
    await (await range.getEndInput()).setValue(end);
  };

  beforeEach(async () => {
    today.set('2026-09-02');

    await TestBed.configureTestingModule({
      imports: [PeriodFilter],
      providers: [{ provide: ClockService, useValue: { today } }],
    }).compileComponents();

    fixture = TestBed.createComponent(PeriodFilter);
    loader = TestbedHarnessEnvironment.loader(fixture);
    emitted = [];
    fixture.componentInstance.filterChange.subscribe((filter) => emitted.push(filter));
    await fixture.whenStable();
  });

  it('should offer three presets and a custom range, starting from the last 7 days', async () => {
    expect(options().map((option) => option.textContent.trim())).toEqual(['7 days', '14 days', '30 days', 'Custom']);
    expect(chosen()).toEqual(['7 days']);
    expect(await rangeInput()).toBeNull();
  });

  it.each([
    ['14 days', { preset: 'last14', startDate: '2026-08-20', endDate: '2026-09-02' }],
    ['30 days', { preset: 'last30', startDate: '2026-08-04', endDate: '2026-09-02' }],
  ])('should emit the range of the %s preset', async (label, filter) => {
    await choose(label);

    expect(chosen()).toEqual([label]);
    expect(emitted).toEqual([filter]);
  });

  it('should ask for the dates of a custom range before emitting it', async () => {
    await choose('Custom');

    expect(chosen()).toEqual(['Custom']);
    expect(await rangeInput()).not.toBeNull();
    expect(emitted).toEqual([]);
  });

  it('should emit a custom range once both dates are entered', async () => {
    await choose('Custom');
    const range = (await rangeInput())!;

    await (await range.getStartInput()).setValue('8/10/2026');
    expect(emitted).toEqual([]);

    await (await range.getEndInput()).setValue('8/15/2026');
    expect(emitted).toEqual([{ preset: 'custom', startDate: '2026-08-10', endDate: '2026-08-15' }]);
  });

  it('should accept a custom range of a single day', async () => {
    await choose('Custom');

    await enterRange('8/10/2026', '8/10/2026');

    expect(emitted).toEqual([{ preset: 'custom', startDate: '2026-08-10', endDate: '2026-08-10' }]);
  });

  it.each([
    ['that ends before it starts', '8/20/2026', '8/10/2026'],
    ['with a date that is not one', '8/10/2026', 'soon'],
  ])('should not emit a custom range %s', async (_case, start, end) => {
    await choose('Custom');

    await enterRange(start, end);

    expect(emitted).toEqual([]);
  });

  it('should follow the filter it is given', async () => {
    fixture.componentRef.setInput('filter', { preset: 'last30', startDate: '2026-08-04', endDate: '2026-09-02' });
    await fixture.whenStable();

    expect(chosen()).toEqual(['30 days']);
  });

  it('should end a custom range today at the latest, also after the day changes', async () => {
    await choose('Custom');
    // Not the `max` attribute: Material writes it in UTC, so it depends on the time zone.
    const latest = () =>
      (fixture.debugElement.query(By.directive(MatDateRangeInput)).componentInstance as MatDateRangeInput<Date>).max;
    expect(latest()).toEqual(new Date(2026, 8, 2));

    today.set('2026-10-01');
    await fixture.whenStable();

    expect(latest()).toEqual(new Date(2026, 9, 1));
  });
});

describe('getPresetDateRange', () => {
  it.each([
    ['last7', '2026-08-27'],
    ['last14', '2026-08-20'],
    ['last30', '2026-08-04'],
  ] as const)('should end %s today and count today in', (preset, startDate) => {
    expect(getPresetDateRange(preset, '2026-09-02')).toEqual({ startDate, endDate: '2026-09-02' });
  });
});

describe('formatPeriodLabel', () => {
  it.each([
    [{ preset: 'last7', startDate: '2026-08-27', endDate: '2026-09-02' }, '7 days'],
    [{ preset: 'last14', startDate: '2026-08-20', endDate: '2026-09-02' }, '14 days'],
    [{ preset: 'last30', startDate: '2026-08-04', endDate: '2026-09-02' }, '30 days'],
    [{ preset: 'custom', startDate: '2026-10-01', endDate: '2026-10-15' }, '10/01 – 10/15'],
    [{ preset: 'custom', startDate: '2026-10-01', endDate: '' }, 'custom'],
    [{ preset: 'custom', startDate: '', endDate: '' }, 'custom'],
  ] satisfies [PeriodFilterValue, string][])('should label %o', (filter, label) => {
    expect(formatPeriodLabel(filter)).toBe(label);
  });
});
