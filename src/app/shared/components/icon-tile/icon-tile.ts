import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import type { IconTileSize } from './icon-tile-size.type';
import type { IconTileTone } from './icon-tile-tone.type';

@Component({
  selector: 'app-icon-tile',
  imports: [MatIconModule],
  templateUrl: './icon-tile.html',
  styleUrl: './icon-tile.scss',
  host: {
    '[class]': 'hostClass()',
    '[style.background-color]': 'fill()',
  },
})
export class IconTile {
  readonly icon = input.required<string>();
  readonly tone = input<IconTileTone>('neutral');
  readonly size = input<IconTileSize>('md');
  // A category's own colour. It replaces the tone's background.
  readonly fill = input<string>();
  // Read out in place of the icon. Leave it out where the text beside the tile already says the same.
  readonly label = input<string>();

  readonly hostClass = computed(() => `tile size-${this.size()} tone-${this.tone()}`);
}
