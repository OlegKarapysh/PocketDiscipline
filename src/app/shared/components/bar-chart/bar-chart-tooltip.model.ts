import type { BarChartTooltipRow } from './bar-chart-tooltip-row.model';

export interface BarChartTooltip {
  readonly title: string;
  readonly rows: readonly BarChartTooltipRow[];
  readonly note?: string;
}
