import { Component, computed, input } from '@angular/core';
import { BarChart } from '../../../../shared/components/bar-chart/bar-chart';
import type { BarChartBar } from '../../../../shared/components/bar-chart/bar-chart-bar.model';
import type { BarChartScale } from '../../../../shared/components/bar-chart/bar-chart-scale.model';
import { MONEY_FORMAT } from '../../../../shared/constants/money-format.const';
import type { SpendingTrendPoint } from '../../models/spending-trend-point.model';
import type { TrendGranularity } from '../../models/trend-granularity.type';

// The y-axis tops out at the next multiple of this. It divides by the grid, so every tick is a whole hryvnia.
const Y_SCALE_STEP = 100;
const GRID_DIVISION_COUNT = 4;

const ARIA_LABELS: Record<TrendGranularity, string> = {
  daily: 'Daily spending chart',
  monthly: 'Monthly spending chart',
};

@Component({
  selector: 'app-spending-trend-chart',
  imports: [BarChart],
  templateUrl: './spending-trend-chart.html',
  styleUrl: './spending-trend-chart.scss',
})
export class SpendingTrendChart {
  readonly data = input.required<readonly SpendingTrendPoint[]>();
  readonly granularity = input.required<TrendGranularity>();

  readonly ariaLabel = computed(() => ARIA_LABELS[this.granularity()]);

  readonly scale = computed<BarChartScale>(() => {
    const most = this.data().reduce((max, point) => Math.max(max, point.amount), 0);
    const max = Math.max(Y_SCALE_STEP, Math.ceil(most / Y_SCALE_STEP) * Y_SCALE_STEP);
    return {
      max,
      tickLabels: Array.from({ length: GRID_DIVISION_COUNT + 1 }, (_, i) =>
        MONEY_FORMAT.format((max / GRID_DIVISION_COUNT) * i),
      ),
    };
  });

  readonly bars = computed<BarChartBar[]>(() =>
    this.data().map((point) => ({
      key: point.dateOrMonth,
      axisLabel: point.label,
      ariaLabel: `${point.label}: ${MONEY_FORMAT.format(point.amount)} ₴`,
      segments: [{ value: point.amount, tone: 'primary' }],
      tooltip: {
        title: point.label,
        rows: [{ label: 'Spent', amount: point.amount, emphasis: true }],
        note: point.amount === 0 ? 'No spending recorded' : undefined,
      },
    })),
  );
}
