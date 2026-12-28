import type { BarChartScale } from '../components/bar-chart/bar-chart-scale.model';

/** A scale that tops out at the next multiple of `step` above `most`, with a label at each of its `divisions`. */
export function roundedScale(
  most: number,
  step: number,
  divisions: number,
  format: (value: number) => string,
): BarChartScale {
  const max = Math.max(step, Math.ceil(most / step) * step);
  return { max, tickLabels: Array.from({ length: divisions + 1 }, (_, i) => format((max / divisions) * i)) };
}
