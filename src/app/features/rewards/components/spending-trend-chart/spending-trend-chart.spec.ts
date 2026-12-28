import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { SpendingTrendChart } from './spending-trend-chart';
import type { SpendingTrendPoint } from '../../models/spending-trend-point.model';
import type { TrendGranularity } from '../../models/trend-granularity.type';

describe('SpendingTrendChart', () => {
  let fixture: ComponentFixture<SpendingTrendChart>;

  const DAYS: SpendingTrendPoint[] = [
    { dateOrMonth: '2026-09-01', label: '1 Sep', amount: 50 },
    { dateOrMonth: '2026-09-02', label: '2 Sep', amount: 0 },
    { dateOrMonth: '2026-09-03', label: '3 Sep', amount: 1500 },
  ];
  const MONTHS: SpendingTrendPoint[] = [
    { dateOrMonth: '2025-12', label: "Dec '25", amount: 700 },
    { dateOrMonth: '2026-01', label: "Jan '26", amount: 300 },
  ];

  const money = (value: number) => value.toLocaleString('uk-UA');
  const host = () => fixture.nativeElement as HTMLElement;
  const bars = () => Array.from(host().querySelectorAll('.chart-bar-group'));
  const texts = (selector: string) =>
    Array.from(host().querySelectorAll(selector), (element) => element.textContent.trim());
  const tickLabels = () => texts('.axis-label[text-anchor="end"]');

  const render = async (data: SpendingTrendPoint[], granularity: TrendGranularity = 'daily') => {
    fixture.componentRef.setInput('data', data);
    fixture.componentRef.setInput('granularity', granularity);
    await fixture.whenStable();
  };
  const tap = async (index: number) => {
    bars()[index].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SpendingTrendChart],
    }).compileComponents();

    fixture = TestBed.createComponent(SpendingTrendChart);
  });

  it('should draw a bar for each day, and the zero bar for a day without spending', async () => {
    await render(DAYS);

    expect(bars().map((bar) => bar.querySelector('.bar-segment') !== null)).toEqual([true, false, true]);
    expect(bars().map((bar) => bar.querySelector('.zero-bar') !== null)).toEqual([false, true, false]);
  });

  it('should draw the bars in proportion to the amounts', async () => {
    await render([
      { dateOrMonth: '2026-09-01', label: '1 Sep', amount: 50 },
      { dateOrMonth: '2026-09-02', label: '2 Sep', amount: 200 },
    ]);

    const [small, large] = Array.from(host().querySelectorAll('.bar-segment'), (b) => Number(b.getAttribute('height')));
    expect(large / small).toBeCloseTo(4);
  });

  it('should not draw spending in the colour of earned money', async () => {
    await render(DAYS);

    const tones = Array.from(host().querySelectorAll('.bar-segment'), (bar) => bar.getAttribute('data-tone'));
    expect(tones).toEqual(['primary', 'primary']);
  });

  it.each([
    ['daily', DAYS, 'Daily spending chart', ['1 Sep', '2 Sep', '3 Sep']],
    ['monthly', MONTHS, 'Monthly spending chart', ["Dec '25", "Jan '26"]],
  ] as const)('should name a %s chart and its bars', async (granularity, data, name, labels) => {
    await render([...data], granularity);

    expect(host().querySelector('svg')?.getAttribute('aria-label')).toBe(name);
    expect(texts('.chart-bar-group .axis-label')).toEqual(labels);
  });

  it('should tell screen readers what was spent on each day', async () => {
    await render(DAYS);

    expect(bars().map((bar) => bar.getAttribute('aria-label'))).toEqual([
      '1 Sep: 50 ₴',
      '2 Sep: 0 ₴',
      `3 Sep: ${money(1500)} ₴`,
    ]);
  });

  it('should show what was spent on a tapped day', async () => {
    await render(DAYS);
    expect(host().querySelector('.chart-tooltip')).toBeNull();

    await tap(2);

    expect(texts('.tooltip-title')).toEqual(['3 Sep']);
    expect(texts('.tooltip-row .row-label')).toEqual(['Spent']);
    expect(texts('.tooltip-row app-amount')).toEqual([`${money(1500)}₴`]);
    expect(texts('.tooltip-note')).toEqual([]);
  });

  it('should say that nothing was spent on a tapped day without spending', async () => {
    await render(DAYS);

    await tap(1);

    expect(texts('.tooltip-title')).toEqual(['2 Sep']);
    expect(texts('.tooltip-row app-amount')).toEqual(['0₴']);
    expect(texts('.tooltip-note')).toEqual(['No spending recorded']);
  });

  it.each([
    [0, ['0', '25', '50', '75', '100']],
    [13, ['0', '25', '50', '75', '100']],
    [200, ['0', '50', '100', '150', '200']],
    [201, ['0', '75', '150', '225', '300']],
    [141_976, ['0', money(35_500), money(71_000), money(106_500), money(142_000)]],
  ])('should fit the scale to the largest amount, %i ₴, in whole hryvnias', async (amount, ticks) => {
    await render([{ dateOrMonth: '2026-09-01', label: '1 Sep', amount }]);

    expect(tickLabels()).toEqual(ticks);
  });
});
