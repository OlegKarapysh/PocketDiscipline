import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { SpendingDonutChart } from './spending-donut-chart';
import type { CategorySpendingBreakdown } from '../../models/category-spending-breakdown.model';

describe('SpendingDonutChart', () => {
  let fixture: ComponentFixture<SpendingDonutChart>;
  let mockBreakdown: CategorySpendingBreakdown[];

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => element().querySelector(selector)?.textContent.trim();
  const segments = () => Array.from(element().querySelectorAll('.donut-segment'));
  const legendItems = () => Array.from(element().querySelectorAll('.legend-item'));
  const show = async (data: CategorySpendingBreakdown[], totalSpent: number) => {
    fixture.componentRef.setInput('data', data);
    fixture.componentRef.setInput('totalSpent', totalSpent);
    await fixture.whenStable();
  };
  const point = async (target: Element, type: 'mouseenter' | 'mouseleave') => {
    target.dispatchEvent(new MouseEvent(type));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    mockBreakdown = [
      {
        categoryId: 'cat-food',
        categoryName: 'Food & Treats',
        color: '#ff9800',
        icon: 'fastfood',
        totalSpent: 300,
        percentage: 30,
      },
      {
        categoryId: 'cat-gear',
        categoryName: 'Gear & Tech',
        color: '#2196f3',
        icon: 'devices',
        totalSpent: 700,
        percentage: 70,
      },
    ];

    await TestBed.configureTestingModule({
      imports: [SpendingDonutChart],
    }).compileComponents();

    fixture = TestBed.createComponent(SpendingDonutChart);
  });

  it('should show a total of zero and no segments without data', async () => {
    await show([], 0);

    expect(text('.center-label')).toBe('Total spent');
    expect(text('.center-value')).toMatch(/^0\s*₴$/);
    expect(segments()).toEqual([]);
  });

  it.each([
    [999_999, 'size-md'],
    [1_000_000, 'size-sm'],
  ])('should shrink an amount too long for the ring: %i ₴ in %s', async (total, size) => {
    await show(mockBreakdown, total);

    expect(element().querySelector('.center-value')?.classList).toContain(size);
  });

  it('should list each category with its share and amount', async () => {
    await show(mockBreakdown, 1000);

    expect(text('.center-value')).toMatch(/^1\s000\s*₴$/);
    expect(
      legendItems().map((item) =>
        ['.legend-name', '.legend-percent', '.legend-amount'].map((part) =>
          item.querySelector(part)?.textContent.trim(),
        ),
      ),
    ).toEqual([
      ['Food & Treats', '30%', expect.stringMatching(/^300\s*₴$/)],
      ['Gear & Tech', '70%', expect.stringMatching(/^700\s*₴$/)],
    ]);
  });

  it('should draw each category in its colour, as long as its share, one after the other', async () => {
    await show(mockBreakdown, 1000);
    const wholeRing = 2 * Math.PI * Number(element().querySelector('.donut-track')?.getAttribute('r'));

    const shares = segments().map((segment) => ({
      color: segment.getAttribute('stroke'),
      start: -Number(segment.getAttribute('stroke-dashoffset')) / wholeRing,
      length: Number(segment.getAttribute('stroke-dasharray')?.split(' ')[0]) / wholeRing,
    }));

    expect(shares).toEqual([
      { color: '#ff9800', start: expect.closeTo(0) as number, length: expect.closeTo(0.3) as number },
      { color: '#2196f3', start: expect.closeTo(0.3) as number, length: expect.closeTo(0.7) as number },
    ]);
  });

  it.each([
    ['segment', segments, 'hovered'],
    ['legend item', legendItems, 'highlighted'],
  ])('should show a category in the centre while its %s is pointed at', async (_part, parts, highlight) => {
    await show(mockBreakdown, 1000);
    const second = parts()[1];

    await point(second, 'mouseenter');

    expect(text('.center-label')).toBe('Gear & Tech');
    expect(text('.center-value')).toMatch(/^700\s*₴$/);
    expect(text('.center-sub')).toBe('70%');
    expect(parts().map((part) => part.classList.contains(highlight))).toEqual([false, true]);

    await point(second, 'mouseleave');

    expect(text('.center-label')).toBe('Total spent');
    expect(parts().map((part) => part.classList.contains(highlight))).toEqual([false, false]);
  });
});
