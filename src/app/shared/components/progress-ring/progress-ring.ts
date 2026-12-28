import { Component, input } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

@Component({
  selector: 'app-progress-ring',
  imports: [MatProgressSpinnerModule],
  templateUrl: './progress-ring.html',
  styleUrl: './progress-ring.scss',
  host: {
    '[style.width.px]': 'diameter()',
    '[style.height.px]': 'diameter()',
  },
})
export class ProgressRing {
  // From 0 to 100.
  readonly value = input.required<number>();
  readonly diameter = input(84);
  readonly strokeWidth = 8;
}
