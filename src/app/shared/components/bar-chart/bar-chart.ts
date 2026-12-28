import { Component, computed, input, signal } from '@angular/core';
import { Amount } from '../amount/amount';
import { FloatAt } from '../../directives/float-at';
import { ObserveWidth } from '../../directives/observe-width';
import type { ChartGridLine } from '../../models/chart-grid-line.model';
import type { TooltipPosition } from '../../models/tooltip-position.model';
import type { BarChartBar } from './bar-chart-bar.model';
import type { BarChartLegendItem } from './bar-chart-legend-item.model';
import type { BarChartScale } from './bar-chart-scale.model';

// The chart is drawn at its container's measured width, one user unit per CSS pixel; this is the
// width it assumes until that first measurement arrives.
const INITIAL_WIDTH = 600;
const VIEWBOX_HEIGHT = 260;
// Axis labels are 11px Geist Mono (label-small on .pd-num). Every glyph, digits, spaces and ₴ alike,
// advances 0.6em, which is 6.6px, so a label's rendered width follows from its length. Chromium on
// Linux places glyphs on whole pixels, which makes that 7px: the room a label is given has to cover it,
// or the longest labels are clipped there while they fit on Windows.
const AXIS_CHAR_WIDTH = 7;
const Y_AXIS_LABEL_GAP = 5;
const X_LABEL_GAP = 9;
// Fewer bars than this are drawn as wide as this many would be: a lone bar would otherwise be a block
// that fills most of the chart.
const WIDEST_BAR_COUNT = 7;
const NARROWEST_BAR_WIDTH = 4;
// The frame that marks a bar on hover and focus stands this far outside it, or it would vanish against a
// bar that fills the scale.
const BAR_FRAME_GAP = 3;

// Draws bars that its consumer has already aggregated: the consumer chooses the scale and writes
// every label and tooltip, and frames the chart in its own card.
@Component({
  selector: 'app-bar-chart',
  imports: [Amount, FloatAt, ObserveWidth],
  templateUrl: './bar-chart.html',
  styleUrl: './bar-chart.scss',
  // On the document, because a bar that the mouse points at does not have the focus.
  host: { '(document:keydown.escape)': 'closeOpenTooltip()' },
})
export class BarChart {
  readonly bars = input.required<readonly BarChartBar[]>();
  readonly scale = input.required<BarChartScale>();
  readonly ariaLabel = input.required<string>();
  readonly legend = input<readonly BarChartLegendItem[]>([]);

  private readonly openKey = signal<string | null>(null);
  readonly tooltipAnchor = signal<TooltipPosition>({ x: 0, y: 0 });
  readonly tooltip = computed(() => this.bars().find((bar) => bar.key === this.openKey())?.tooltip ?? null);

  readonly width = signal(INITIAL_WIDTH);
  readonly viewBox = computed(() => `0 0 ${this.width()} ${VIEWBOX_HEIGHT}`);

  readonly chartBaselineY = VIEWBOX_HEIGHT - 35;
  readonly chartTopY = 20;
  readonly chartHeight = this.chartBaselineY - this.chartTopY;
  readonly chartRightX = computed(() => this.width() - 15);
  readonly axisLabelYOffset = 4;
  readonly axisLabelYPos = this.chartBaselineY + 20;
  // Down to the bottom edge, so the label under a bar opens that bar too.
  readonly hitboxHeight = VIEWBOX_HEIGHT - this.chartTopY;
  readonly frameTopY = this.chartTopY - BAR_FRAME_GAP;
  readonly frameHeight = this.chartHeight + BAR_FRAME_GAP;
  readonly zeroBarHeight = 2;
  readonly zeroBarY = this.chartBaselineY - this.zeroBarHeight;

  readonly gridLines = computed<ChartGridLine[]>(() => {
    const labels = this.scale().tickLabels;
    const divisions = labels.length - 1;
    return labels.map((label, i) => ({ y: this.chartBaselineY - (this.chartHeight / divisions) * i, label }));
  });

  readonly chartLeftX = computed(() => {
    const longest = Math.max(...this.scale().tickLabels.map((label) => label.length));
    return Math.ceil(longest * AXIS_CHAR_WIDTH) + Y_AXIS_LABEL_GAP;
  });
  readonly yAxisTextX = computed(() => this.chartLeftX() - Y_AXIS_LABEL_GAP);

  readonly plottedBars = computed(() => {
    const bars = this.bars();
    const totalBars = bars.length;
    if (totalBars === 0) {
      return [];
    }

    const longestLabel = Math.max(...bars.map((bar) => bar.axisLabel.length));
    const max = this.scale().max;
    const chartLeftX = this.chartLeftX();
    const plotWidth = this.chartRightX() - chartLeftX;
    const slotWidth = plotWidth / totalBars;
    const share = (plotWidth / Math.max(totalBars, WIDEST_BAR_COUNT)) * 0.65;
    // Years of months on a phone leave a slot narrower than the narrowest bar; the bar then fills its slot.
    const barWidth = Math.min(Math.max(share, NARROWEST_BAR_WIDTH), slotWidth);
    const gap = (slotWidth - barWidth) / 2;
    const frameGap = Math.min(BAR_FRAME_GAP, gap);

    let labelInterval = 1;
    if (totalBars > 31) {
      labelInterval = Math.ceil(totalBars / 7);
    } else if (totalBars > 16) {
      labelInterval = 5;
    } else if (totalBars > 10) {
      labelInterval = 2;
    }
    const labelSpacing = longestLabel * AXIS_CHAR_WIDTH + X_LABEL_GAP;
    labelInterval = Math.max(labelInterval, Math.ceil(labelSpacing / slotWidth));
    const lastIndex = totalBars - 1;
    // A label is centred under its bar, but never so close to an edge that part of it is cut off.
    const labelHalfWidth = (longestLabel * AXIS_CHAR_WIDTH) / 2;
    const maxLabelX = this.width() - labelHalfWidth;

    return bars.map((bar, index) => {
      const slotX = chartLeftX + index * slotWidth;
      const x = slotX + gap;
      let top = this.chartBaselineY;
      const segments = bar.segments
        .filter((segment) => segment.value > 0)
        .map((segment) => {
          const height = (segment.value / max) * this.chartHeight;
          top -= height;
          return { tone: segment.tone, y: top, height };
        });

      return {
        key: bar.key,
        ariaLabel: bar.ariaLabel,
        axisLabel: bar.axisLabel,
        axisLabelX: Math.min(Math.max(x + barWidth / 2, labelHalfWidth), maxLabelX),
        showLabel:
          index === 0 || index === lastIndex || (index % labelInterval === 0 && lastIndex - index >= labelInterval),
        slotX,
        slotWidth,
        frameX: x - frameGap,
        frameWidth: barWidth + 2 * frameGap,
        x,
        width: barWidth,
        segments,
      };
    });
  });

  // A tap also enters and focuses the bar on its way to the click. So hover opens the tooltip only for
  // a mouse and focus only for the keyboard, and a tap or a click toggles it.
  onBarPointerEnter(key: string, event: PointerEvent): void {
    if (event.pointerType === 'mouse') {
      this.showTooltip(key, event);
    }
  }

  onBarPointerMove(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && this.openKey() !== null) {
      this.anchorTooltipAtPointer(event);
    }
  }

  onBarPointerLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') {
      this.openKey.set(null);
    }
  }

  onBarClick(key: string, event: MouseEvent): void {
    if (this.openKey() === key) {
      this.openKey.set(null);
    } else {
      this.showTooltip(key, event);
    }
  }

  onBarFocus(key: string, event: FocusEvent): void {
    const target = event.currentTarget;
    if (target instanceof Element && target.matches(':focus-visible')) {
      this.showTooltipAbove(key, target);
    }
  }

  // Escape leaves the focus on the bar, so Enter and Space open its tooltip again.
  onBarActivate(key: string, event: Event): void {
    // Space would scroll the page too.
    event.preventDefault();
    if (event.currentTarget instanceof Element) {
      this.showTooltipAbove(key, event.currentTarget);
    }
  }

  closeTooltip(key: string): void {
    if (this.openKey() === key) {
      this.openKey.set(null);
    }
  }

  closeOpenTooltip(): void {
    this.openKey.set(null);
  }

  private showTooltipAbove(key: string, bar: Element): void {
    const rect = bar.getBoundingClientRect();
    this.openKey.set(key);
    this.tooltipAnchor.set({ x: rect.left + rect.width / 2, y: rect.top });
  }

  private showTooltip(key: string, event: MouseEvent): void {
    this.openKey.set(key);
    this.anchorTooltipAtPointer(event);
  }

  private anchorTooltipAtPointer(event: MouseEvent): void {
    this.tooltipAnchor.set({ x: event.clientX, y: event.clientY });
  }
}
