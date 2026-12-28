import { Component, computed, input, signal } from '@angular/core';

import { Amount } from '../../../../shared/components/amount/amount';
import type { AmountSize } from '../../../../shared/components/amount/amount-size.type';
import { IconTile } from '../../../../shared/components/icon-tile/icon-tile';
import type { CategorySpendingBreakdown } from '../../models/category-spending-breakdown.model';
import type { DonutSlice } from './donut-slice.model';

const CIRCUMFERENCE = 2 * Math.PI * 70;
// From seven digits on, an amount in the normal size runs over the ring around it.
const MAX_NORMAL_SIZE_AMOUNT = 999_999;

@Component({
  selector: 'app-spending-donut-chart',
  templateUrl: './spending-donut-chart.html',
  styleUrl: './spending-donut-chart.scss',
  imports: [Amount, IconTile],
})
export class SpendingDonutChart {
  readonly data = input<CategorySpendingBreakdown[]>([]);
  readonly totalSpent = input<number>(0);
  readonly hoveredCategoryId = signal<string | null>(null);

  readonly circumference = CIRCUMFERENCE;

  readonly slices = computed<DonutSlice[]>(() => {
    const items = this.data();
    const total = this.totalSpent();

    if (total <= 0 || items.length === 0) {
      return [];
    }

    let offset = 0;
    return items.map((category) => {
      const fraction = category.totalSpent / total;
      const arcLength = fraction * CIRCUMFERENCE;
      const slice: DonutSlice = {
        category,
        dashArray: `${arcLength} ${CIRCUMFERENCE}`,
        dashOffset: -offset,
      };
      offset += arcLength;
      return slice;
    });
  });

  // Taken from the total, so the amount keeps its size while the pointer moves between categories.
  readonly centerSize = computed<AmountSize>(() => (this.totalSpent() > MAX_NORMAL_SIZE_AMOUNT ? 'sm' : 'md'));

  readonly activeCategory = computed<CategorySpendingBreakdown | null>(() => {
    const id = this.hoveredCategoryId();
    if (!id) return null;
    return this.data().find((c) => c.categoryId === id) ?? null;
  });

  setHovered(categoryId: string | null): void {
    this.hoveredCategoryId.set(categoryId);
  }
}
