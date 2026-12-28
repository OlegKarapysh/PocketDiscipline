import type { BarChartScale } from '../components/bar-chart/bar-chart-scale.model';

/**
 * A scale that tops out at the first multiple of `step` that `most` fits under, with a label at each of its
 * `divisions`. `step` has to be a multiple of `divisions`, or the labels come out as fractions.
 */
export function roundedScale(
  most: number,
  step: number,
  divisions: number,
  format: (value: number) => string,
): BarChartScale {
  const max = Math.max(step, Math.ceil(most / step) * step);
  return { max, tickLabels: Array.from({ length: divisions + 1 }, (_, i) => format((max / divisions) * i)) };
}
