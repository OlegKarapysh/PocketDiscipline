import { NgTemplateOutlet } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-list-row',
  imports: [NgTemplateOutlet, RouterLink, MatIconModule],
  templateUrl: './list-row.html',
  styleUrl: './list-row.scss',
})
export class ListRow {
  readonly icon = input.required<string>();
  readonly label = input.required<string>();
  /** The page the row opens. Without it the row is a button and emits `action`. */
  readonly link = input<string>();
  readonly danger = input(false);
  readonly action = output();
}
