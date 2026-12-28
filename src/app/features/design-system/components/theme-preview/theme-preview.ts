import { Component, computed, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Amount } from '../../../../shared/components/amount/amount';
import { Badge } from '../../../../shared/components/badge/badge';
import { IconTile } from '../../../../shared/components/icon-tile/icon-tile';
import { StreakBadge } from '../../../../shared/components/streak-badge/streak-badge';
import { COLOR_ROLES } from '../../constants/color-roles.const';

// Shows the colour roles in one scheme, whichever the page itself is in.
@Component({
  selector: 'app-theme-preview',
  imports: [MatButtonModule, MatIconModule, MatProgressBarModule, Amount, Badge, IconTile, StreakBadge],
  templateUrl: './theme-preview.html',
  styleUrl: './theme-preview.scss',
  host: {
    '[class]': 'schemeClass()',
  },
})
export class ThemePreview {
  readonly scheme = input.required<'light' | 'dark'>();

  readonly roles = COLOR_ROLES;
  readonly schemeClass = computed(() => `scheme-${this.scheme()}`);
  readonly heading = computed(() => (this.scheme() === 'light' ? 'Light' : 'Dark'));
}
