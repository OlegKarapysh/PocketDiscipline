import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toDateKey } from '../../../core/dates/date-key';
import { FloatAt } from '../../directives/float-at';
import { ObserveWidth } from '../../directives/observe-width';
import { BarChart } from './bar-chart';
import type { BarChartBar } from './bar-chart-bar.model';
import type { BarChartScale } from './bar-chart-scale.model';
import type { BarChartSegment } from './bar-chart-segment.model';
import type { BarChartTooltip } from './bar-chart-tooltip.model';

describe('BarChart', () => {
  let fixture: ComponentFixture<BarChart>;

  const SCALE: BarChartScale = { max: 100, tickLabels: ['0', '25', '50', '75', '100'] };

  const bar = (key: string, segments: BarChartSegment[] = [], tooltip: Partial<BarChartTooltip> = {}): BarChartBar => ({
    key,
    axisLabel: `${key.slice(5, 7)}/${key.slice(8)}`,
    ariaLabel: `${key}: bar`,
    segments,
    tooltip: { title: key, rows: [], ...tooltip },
  });
  const day = (offset: number) => toDateKey(new Date(2026, 0, 1 + offset));
  const days = (count: number) =>
    Array.from({ length: count }, (_, i) => bar(day(i), [{ value: 10, tone: 'primary' }]));
  const months = (count: number) =>
    Array.from({ length: count }, (_, i): BarChartBar => {
      const start = new Date(2020, i, 1);
      const label = `${start.toLocaleDateString('en-US', { month: 'short' })} '${String(start.getFullYear()).slice(-2)}`;
      return { ...bar(toDateKey(start)), axisLabel: label };
    });

  const render = (bars: BarChartBar[], scale = SCALE, width?: number) => {
    if (width !== undefined) {
      fixture.debugElement.query(By.directive(ObserveWidth)).triggerEventHandler('appObserveWidth', width);
    }
    fixture.componentRef.setInput('bars', bars);
    fixture.componentRef.setInput('scale', scale);
    fixture.detectChanges();
  };

  const host = () => fixture.nativeElement as HTMLElement;
  const attr = (element: Element | null | undefined, name: string) => Number(element?.getAttribute(name));
  const groups = () => Array.from(host().querySelectorAll('.chart-bar-group'));
  const labelledIndexes = () => groups().flatMap((group, i) => (group.querySelector('.axis-label') ? [i] : []));
  const labelCentres = () =>
    groups()
      .flatMap((group) => group.querySelector('.axis-label') ?? [])
      .map((t) => attr(t, 'x'));
  const tooltip = () => host().querySelector('.chart-tooltip');

  const tooltipAnchor = () => fixture.debugElement.query(By.directive(FloatAt)).injector.get(FloatAt).appFloatAt();

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BarChart],
    }).compileComponents();

    fixture = TestBed.createComponent(BarChart);
    fixture.componentRef.setInput('ariaLabel', 'Daily test chart');
    fixture.componentRef.setInput('bars', []);
    fixture.componentRef.setInput('scale', SCALE);
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should label the chart and every bar for screen readers', () => {
    render(days(2));

    expect(host().querySelector('svg')?.getAttribute('aria-label')).toBe('Daily test chart');
    expect(groups().map((group) => group.getAttribute('aria-label'))).toEqual(['2026-01-01: bar', '2026-01-02: bar']);
    expect(groups().every((group) => group.getAttribute('tabindex') === '0')).toBe(true);
  });

  it('should draw only the axes when there are no bars', () => {
    render([]);

    expect(groups()).toHaveLength(0);
    expect(host().querySelectorAll('.grid-line')).toHaveLength(5);
  });

  it('should start the plot after the widest tick label', () => {
    render(days(1), { max: 150_000, tickLabels: ['0', '50 000', '100 000', '150 000'] });

    // "150 000" is seven 11px Geist Mono glyphs, about 46px wide, drawn right-aligned at its x.
    const tickX = attr(host().querySelector('.axis-label[text-anchor="end"]'), 'x');
    expect(tickX).toBeGreaterThanOrEqual(7 * 6.6);
    expect(attr(host().querySelector('.grid-line'), 'x1')).toBeGreaterThan(tickX);
    expect(attr(host().querySelector('.bar-hitbox'), 'x')).toBeGreaterThan(tickX);
  });

  it('should stack segments from the baseline at their share of the scale', () => {
    render([
      bar(day(0), [
        { value: 50, tone: 'reward' },
        { value: 25, tone: 'primary' },
      ]),
    ]);

    const baseline = attr(host().querySelector('.baseline'), 'y1');
    const plotHeight = baseline - Math.min(...Array.from(host().querySelectorAll('.grid-line'), (l) => attr(l, 'y1')));
    const [first, second] = Array.from(host().querySelectorAll('.bar-segment'));

    expect(attr(first, 'height')).toBeCloseTo(plotHeight * 0.5);
    expect(attr(first, 'y') + attr(first, 'height')).toBeCloseTo(baseline);
    expect(attr(second, 'height')).toBeCloseTo(plotHeight * 0.25);
    expect(attr(second, 'y') + attr(second, 'height')).toBeCloseTo(attr(first, 'y'));
    expect([first, second].map((segment) => segment.getAttribute('data-tone'))).toEqual(['reward', 'primary']);
    expect(host().querySelector('.zero-bar')).toBeNull();
  });

  it('should draw the zero bar for a bar with no segments or only zero ones', () => {
    render([bar(day(0)), bar(day(1), [{ value: 0, tone: 'primary' }]), bar(day(2), [{ value: 5, tone: 'primary' }])]);

    expect(groups().map((group) => group.querySelector('.zero-bar') !== null)).toEqual([true, true, false]);
    expect(host().querySelectorAll('.bar-segment')).toHaveLength(1);
  });

  it('should draw a few bars no wider than the bars of a week, each in the middle of its slot', () => {
    const widthOf = (count: number) => {
      render(days(count));
      return attr(host().querySelector('.bar-segment'), 'width');
    };
    const week = widthOf(7);

    expect(widthOf(8)).toBeLessThan(week);
    expect(widthOf(2)).toBeCloseTo(week);
    expect(widthOf(1)).toBeCloseTo(week);

    const [plot, only] = ['.grid-line', '.bar-segment'].map((selector) => host().querySelector(selector));
    expect(attr(only, 'x') + week / 2).toBeCloseTo((attr(plot, 'x1') + attr(plot, 'x2')) / 2);
  });

  it.each([
    [1, 600],
    [7, 280],
    [30, 280],
    [90, 280],
    [30, 1200],
  ])('should fit %i bars into a chart %i px wide, without overlaps', (count, width) => {
    render(days(count), SCALE, width);
    const [plot] = host().querySelectorAll('.grid-line');
    const edges = Array.from(host().querySelectorAll('.bar-segment')).flatMap((segment) => [
      attr(segment, 'x'),
      attr(segment, 'x') + attr(segment, 'width'),
    ]);

    expect(edges).toHaveLength(count * 2);
    // Bars that fill their slots meet at an edge, where rounding may put one a hair past the other.
    const hair = 1e-6;
    edges.slice(1).forEach((edge, i) => {
      expect(edge).toBeGreaterThanOrEqual(edges[i] - hair);
    });
    expect(edges[0]).toBeGreaterThanOrEqual(attr(plot, 'x1') - hair);
    expect(edges.at(-1)).toBeLessThanOrEqual(attr(plot, 'x2') + hair);
  });

  it.each([2, 30])('should let a tap anywhere in a plot of %i bars open the nearest one', (count) => {
    render(days(count), SCALE, 280);
    const [plot] = host().querySelectorAll('.grid-line');
    const targets = Array.from(host().querySelectorAll('.bar-hitbox'), (target) => ({
      left: attr(target, 'x'),
      right: attr(target, 'x') + attr(target, 'width'),
    }));
    const bars = Array.from(host().querySelectorAll('.bar-segment'), (b) => attr(b, 'x') + attr(b, 'width') / 2);

    expect(targets[0].left).toBeCloseTo(attr(plot, 'x1'));
    expect(targets.at(-1)?.right).toBeCloseTo(attr(plot, 'x2'));
    targets.slice(1).forEach((target, i) => {
      expect(target.left).toBeCloseTo(targets[i].right);
    });
    targets.forEach((target, i) => {
      expect((target.left + target.right) / 2).toBeCloseTo(bars[i]);
    });
  });

  it('should frame a focused bar outside the bar, so a full one does not hide the frame', () => {
    render([bar(day(0), [{ value: 100, tone: 'primary' }]), bar(day(1))]);
    const [frame, full] = ['.bar-frame', '.bar-segment'].map((selector) => host().querySelector(selector));

    expect(attr(frame, 'x')).toBeLessThan(attr(full, 'x'));
    expect(attr(frame, 'x') + attr(frame, 'width')).toBeGreaterThan(attr(full, 'x') + attr(full, 'width'));
    expect(attr(frame, 'y')).toBeLessThan(attr(full, 'y'));
  });

  describe('x-axis labels', () => {
    it('should label every bar up to 10 bars', () => {
      render(days(10), SCALE, 1200);

      expect(labelledIndexes()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('should label every 2nd bar above 10 bars, and always the last one', () => {
      render(days(11), SCALE, 1200);

      expect(labelledIndexes()).toEqual([0, 2, 4, 6, 8, 10]);
    });

    it('should label every 5th bar above 16 bars, and always the last one', () => {
      render(days(17), SCALE, 1200);

      expect(labelledIndexes()).toEqual([0, 5, 10, 16]);
    });

    it('should show about 7 labels above 31 bars, the first and last among them', () => {
      render(days(40), SCALE, 1200);

      const labelled = labelledIndexes();
      expect(labelled.length).toBeGreaterThanOrEqual(6);
      expect(labelled.length).toBeLessThanOrEqual(8);
      expect(labelled[0]).toBe(0);
      expect(labelled.at(-1)).toBe(39);
    });

    it('should label every day of a week on a wide chart', () => {
      render(days(7), SCALE, 600);

      expect(labelCentres()).toHaveLength(7);
    });

    it('should keep neighbouring day labels from overlapping on a phone-width chart', () => {
      render(days(7), SCALE, 280);

      const centres = labelCentres();
      const gaps = centres.slice(1).map((centre, i) => centre - centres[i]);
      // A label such as "09/24" is five 11px Geist Mono glyphs, about 32px wide.
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(32);
    });

    it('should keep neighbouring month labels from overlapping on a phone-width chart', () => {
      render(months(24), SCALE, 280);

      const centres = labelCentres();
      const gaps = centres.slice(1).map((centre, i) => centre - centres[i]);
      // A label such as "Jan '25" is seven 11px Geist Mono glyphs, about 46px wide.
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(46);
    });

    it('should keep the first and last labels inside a phone-width chart', () => {
      // 84 months, so the bars are narrow enough that the outer labels would overhang the edges.
      render(months(84), SCALE, 280);

      // A label is drawn centred on its x, so half of its width lies on either side.
      const halfLabel = (7 * 6.6) / 2;
      const centres = labelCentres();
      expect(centres[0] - halfLabel).toBeGreaterThanOrEqual(0);
      expect((centres.at(-1) ?? 0) + halfLabel).toBeLessThanOrEqual(280);
    });
  });

  describe('tooltip', () => {
    beforeEach(() => {
      render(days(2));
    });

    const tooltipTitle = () => tooltip()?.querySelector('.tooltip-title')?.textContent.trim();
    const point = (index: number, type: string, pointerType: string, clientX = 100, clientY = 200) => {
      groups()[index].dispatchEvent(new PointerEvent(type, { pointerType, clientX, clientY }));
      fixture.detectChanges();
    };
    // The browser matches :focus-visible on a bar focused from the keyboard, but not by a tap or a click.
    const focus = (index: number, keyboard: boolean) => {
      const group = groups()[index];
      vi.spyOn(group, 'matches').mockImplementation((selector) => keyboard && selector === ':focus-visible');
      group.dispatchEvent(new FocusEvent('focus'));
      fixture.detectChanges();
    };
    const press = (target: EventTarget, key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    const blur = (index: number) => {
      groups()[index].dispatchEvent(new FocusEvent('blur'));
      fixture.detectChanges();
    };
    // A tap enters, leaves and focuses the bar before it clicks it.
    const tap = (index: number, clientX = 100, clientY = 200) => {
      point(index, 'pointerenter', 'touch', clientX, clientY);
      point(index, 'pointerleave', 'touch', clientX, clientY);
      focus(index, false);
      point(index, 'click', 'touch', clientX, clientY);
    };

    it('should open on mouse hover, follow the pointer and close when the pointer leaves', () => {
      point(0, 'pointerenter', 'mouse');
      expect(tooltipTitle()).toBe(day(0));
      expect(tooltipAnchor()).toEqual({ x: 100, y: 200 });

      point(0, 'pointermove', 'mouse', 150, 250);
      expect(tooltipAnchor()).toEqual({ x: 150, y: 250 });

      point(0, 'pointerleave', 'mouse');
      expect(tooltip()).toBeNull();
    });

    it('should open with one tap and close with the next', () => {
      tap(1);
      expect(tooltipTitle()).toBe(day(1));

      tap(1);
      expect(tooltip()).toBeNull();
    });

    it('should stay closed while a finger only passes over a bar', () => {
      point(1, 'pointerenter', 'touch');
      point(1, 'pointermove', 'touch');

      expect(tooltip()).toBeNull();
    });

    it('should move to another bar when that one is tapped', () => {
      tap(1);
      tap(0, 40, 60);

      expect(tooltipTitle()).toBe(day(0));
      expect(tooltipAnchor()).toEqual({ x: 40, y: 60 });
    });

    it('should close on Escape while the mouse points at a bar that does not have the focus', () => {
      point(0, 'pointerenter', 'mouse');
      expect(tooltipTitle()).toBe(day(0));

      press(document.body, 'Escape');
      expect(tooltip()).toBeNull();

      point(0, 'pointermove', 'mouse', 150, 250);
      expect(tooltip()).toBeNull();
    });

    it.each([
      ['Enter', 'Enter'],
      ['Space', ' '],
    ])('should close on Escape while the bar keeps the focus, and open again on %s', (_name, key) => {
      vi.spyOn(groups()[0], 'getBoundingClientRect').mockReturnValue(new DOMRect(30, 70, 20, 100));
      focus(0, true);
      expect(tooltipTitle()).toBe(day(0));

      press(groups()[0], 'Escape');
      expect(tooltip()).toBeNull();

      const event = press(groups()[0], key);
      expect(tooltipTitle()).toBe(day(0));
      expect(tooltipAnchor()).toEqual({ x: 40, y: 70 });
      expect(event.defaultPrevented).toBe(true);
    });

    it('should open on keyboard focus, above the middle of the bar, and close when that bar loses focus', () => {
      vi.spyOn(groups()[0], 'getBoundingClientRect').mockReturnValue(new DOMRect(30, 70, 20, 100));

      focus(0, true);
      expect(tooltipTitle()).toBe(day(0));
      expect(tooltipAnchor()).toEqual({ x: 40, y: 70 });

      blur(1);
      expect(tooltipTitle()).toBe(day(0));

      blur(0);
      expect(tooltip()).toBeNull();
    });
  });

  it('should show the tooltip rows: text, amount, signed amount, swatch, emphasis and note', () => {
    render([
      bar(day(0), [], {
        title: 'Monday',
        rows: [
          { label: 'Count', text: '3 / 10', emphasis: true },
          { label: 'Earned', amount: 1500 },
          { label: 'Reward', amount: 200, signedAmount: true, swatch: 'reward' },
        ],
        note: 'Nothing else',
      }),
    ]);
    groups()[0].dispatchEvent(new MouseEvent('click'));
    fixture.detectChanges();

    const rows = Array.from(tooltip()?.querySelectorAll('.tooltip-row') ?? []);
    expect(tooltip()?.querySelector('.tooltip-title')?.textContent.trim()).toBe('Monday');
    expect(rows.map((row) => row.querySelector('.row-label')?.textContent.trim())).toEqual([
      'Count',
      'Earned',
      'Reward',
    ]);
    expect(rows[0].querySelector('.row-text')?.textContent.trim()).toBe('3 / 10');
    expect(rows[1].querySelector('app-amount')?.textContent).toBe(`${(1500).toLocaleString('uk-UA')}₴`);
    expect(rows[2].querySelector('app-amount')?.textContent).toBe('+200₴');
    expect(rows.map((row) => row.querySelector('.swatch')?.getAttribute('data-tone') ?? null)).toEqual([
      null,
      null,
      'reward',
    ]);
    expect(rows.map((row) => row.classList.contains('emphasis'))).toEqual([true, false, false]);
    expect(tooltip()?.querySelector('.tooltip-note')?.textContent.trim()).toBe('Nothing else');
  });

  it('should hide the legend when it is empty', () => {
    render(days(1));

    expect(host().querySelector('.legend-container')).toBeNull();
  });

  it('should show each legend item with its tone', () => {
    fixture.componentRef.setInput('legend', [
      { label: 'Goals', tone: 'reward' },
      { label: 'Tasks', tone: 'primary' },
    ]);
    render(days(1));

    const items = Array.from(host().querySelectorAll('.legend-item'));
    expect(items.map((item) => item.textContent.trim())).toEqual(['Goals', 'Tasks']);
    expect(items.map((item) => item.querySelector('.swatch')?.getAttribute('data-tone'))).toEqual([
      'reward',
      'primary',
    ]);
  });
});
