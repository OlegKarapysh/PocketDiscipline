import { Component, computed, input, output } from '@angular/core';

import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import type { Goal } from '../../../../core/models/goal.model';
import { GOAL_STATUS } from '../../../../core/models/goal.model';
import { Amount } from '../../../../shared/components/amount/amount';
import { IconTile } from '../../../../shared/components/icon-tile/icon-tile';

@Component({
  imports: [MatCardModule, MatButtonModule, MatIconModule, Amount, IconTile],
  selector: 'app-goal-item',
  styleUrl: './goal-item.scss',
  templateUrl: './goal-item.html',
})
export class GoalItem {
  readonly goal = input.required<Goal>();
  readonly complete = output<string>();
  readonly undo = output<string>();
  readonly edit = output<Goal>();
  readonly delete = output<string>();

  readonly isActive = computed(() => this.goal().status === GOAL_STATUS.ACTIVE);
  readonly isCompleted = computed(() => this.goal().status === GOAL_STATUS.COMPLETED);
}
