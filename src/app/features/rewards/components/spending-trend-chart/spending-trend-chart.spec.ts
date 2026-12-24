import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { By } from '@angular/platform-browser';
import { ObserveWidth } from '../../../../shared/directives/observe-width';
import { SpendingTrendChart } from './spending-trend-chart';
import type { SpendingTrendPoint } from '../../models/spending-trend-point.model';

describe('SpendingTrendChart', () => {
  let fixture: ComponentFixture<SpendingTrendChart>;
  let mockPoints: SpendingTrendPoint[];

  const element = () => fixture.nativeElement as HTMLElement;
  const number = (target: Element, attribute: string) => Number(target.getAttribute(attribute));
  const bars = () => Array.from(element().querySelectorAll('.trend-bar'));
  const bottom = (bar: Element) => number(bar, 'y') + number(bar, 'height');
  const gridLines = () => Array.from(element().querySelectorAll('.grid-line'));
  const labels = (anchor: 'end' | 'middle') =>
    Array.from(element().querySelectorAll(`.axis-label[text-anchor="${anchor}"]`));
  const texts = (targets: Element[]) => targets.map((target) => target.textContent.replace(/\s+/g, ' ').trim());
  const show = async (data: SpendingTrendPoint[], width = 600) => {
    fixture.componentRef.setInput('data', data);
    fixture.debugElement.query(By.directive(ObserveWidth)).triggerEventHandler('appObserveWidth', width);
    await fixture.whenStable();
  };
  const days = (count: number): SpendingTrendPoint[] =>
    Array.from({ length: count }, (_, i) => ({
      dateOrMonth: `2026-09-${String(i + 1).padStart(2, '0')}`,
      label: `${i + 1} Sep`,
      amount: 100,
    }));

  beforeEach(async () => {
    mockPoints = [
      { dateOrMonth: '2026-09-01', label: '1 Sep', amount: 50 },
      { dateOrMonth: '2026-09-02', label: '2 Sep', amount: 0 },
      { dateOrMonth: '2026-09-03', label: '3 Sep', amount: 200 },
    ];

    await TestBed.configureTestingModule({
      imports: [SpendingTrendChart],
    }).compileComponents();

    fixture = TestBed.createComponent(SpendingTrendChart);
    fixture.detectChanges();
  });

  it('should show an axis without bars when there is no data', () => {
    expect(bars()).toEqual([]);
    expect(texts(labels('end'))).toEqual(['100 ₴', '50 ₴', '0 ₴']);
  });

  it('should draw bars in proportion to the amounts, standing on the zero line', async () => {
    await show(mockPoints);
    const [half, none, whole] = bars();
    const zeroLine = number(gridLines()[2], 'y1');

    expect(number(whole, 'height') / number(half, 'height')).toBeCloseTo(4);
    expect(bars().map(bottom)).toEqual([zeroLine, zeroLine, zeroLine].map((y) => expect.closeTo(y) as number));
    expect(number(whole, 'y')).toBeGreaterThan(number(gridLines()[0], 'y1'));
    expect(number(none, 'height')).toBeLessThan(number(half, 'height'));
    expect(bars().map((bar) => bar.classList.contains('has-amount'))).toEqual([true, false, true]);
  });

  it.each([
    [1, 600],
    [7, 280],
    [30, 280],
    [30, 1200],
  ])('should fit %i bars into a chart %i px wide, without overlaps', async (count, width) => {
    await show(days(count), width);
    const left = number(gridLines()[0], 'x1');
    const right = number(gridLines()[0], 'x2');
    const edges = bars().flatMap((bar) => [number(bar, 'x'), number(bar, 'x') + number(bar, 'width')]);

    expect(bars()).toHaveLength(count);
    expect([...edges].sort((a, b) => a - b)).toEqual(edges);
    expect(edges[0]).toBeGreaterThanOrEqual(left);
    expect(edges.at(-1)).toBeLessThanOrEqual(right);
    expect(right).toBeLessThanOrEqual(width);
  });

  it('should label every bar of a short range', async () => {
    await show(days(7));

    expect(texts(labels('middle'))).toEqual(['1 Sep', '2 Sep', '3 Sep', '4 Sep', '5 Sep', '6 Sep', '7 Sep']);
  });

  it('should label the first and the last day of a month, and keep the labels apart on a phone', async () => {
    await show(days(30), 280);
    const shown = texts(labels('middle'));
    const centres = labels('middle').map((label) => number(label, 'x'));
    const gaps = centres.slice(1).map((centre, i) => centre - centres[i]);

    expect([shown[0], shown.at(-1)]).toEqual(['1 Sep', '30 Sep']);
    // "30 Sep" is six 11px Geist Mono glyphs, about 38px wide.
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(39);
  });

  it('should label about six days of a month even where more would fit', async () => {
    await show(days(30), 1200);
    const shown = texts(labels('middle'));

    expect([shown[0], shown.at(-1)]).toEqual(['1 Sep', '30 Sep']);
    expect(shown.length).toBeGreaterThanOrEqual(5);
    expect(shown.length).toBeLessThanOrEqual(7);
  });

  it('should label the y-axis in whole hryvnias', async () => {
    // 13 ₴ with 15% headroom is 14.95 ₴: the axis tops out at 15 ₴ and halves to 8 ₴, not 7,5 ₴.
    await show([{ dateOrMonth: '2026-09-01', label: '1 Sep', amount: 13 }]);

    expect(texts(labels('end'))).toEqual(['15 ₴', '8 ₴', '0 ₴']);
  });

  it('should leave room for the widest y-axis amount before the first bar', async () => {
    await show([{ dateOrMonth: '2026-09-01', label: '1 Sep', amount: 141_976 }]);
    const [top] = labels('end');

    // Nine 11px Geist Mono glyphs, about 57.4px wide, drawn right-aligned at x, so they need that
    // much room to the left of it.
    expect(texts([top])).toEqual(['163 273 ₴']);
    expect(number(top, 'x')).toBeGreaterThanOrEqual(58);
    expect(number(bars()[0], 'x')).toBeGreaterThan(number(top, 'x'));
  });

  it('should show the amount of the bar being pointed at', async () => {
    await show(mockPoints);
    const last = bars()[2];
    expect(element().querySelector('.hover-placeholder')).not.toBeNull();

    last.dispatchEvent(new MouseEvent('mouseenter'));
    await fixture.whenStable();
    expect(element().querySelector('.hover-info')?.textContent).toMatch(/3 Sep:\s*200\s*₴/);
    expect(bars().map((bar) => bar.classList.contains('hovered'))).toEqual([false, false, true]);

    last.dispatchEvent(new MouseEvent('mouseleave'));
    await fixture.whenStable();
    expect(element().querySelector('.hover-placeholder')).not.toBeNull();
    expect(bars().some((bar) => bar.classList.contains('hovered'))).toBe(false);
  });
});
