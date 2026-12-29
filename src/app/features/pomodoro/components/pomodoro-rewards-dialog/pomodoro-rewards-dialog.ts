import { Component, inject, signal } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { EngagementType } from '../../../../core/models/engagement-type.enum';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { moneyAmount } from '../../../../shared/validators/money-amount';
import { ENGAGEMENT_TYPE_LABELS } from '../../constants/engagement-type-labels.const';
import type { PomodoroRewardRates } from '../../models/pomodoro-reward-rates.type';
import { PomodoroRewardRateService } from '../../services/pomodoro-reward-rate.service';

type RewardRatesModel = Record<EngagementType, number | null>;

@Component({
  selector: 'app-pomodoro-rewards-dialog',
  imports: [FormField, MatButtonModule, MatDialogModule, MatFormFieldModule, MatIconModule, MatInputModule],
  templateUrl: './pomodoro-rewards-dialog.html',
  styleUrl: './pomodoro-rewards-dialog.scss',
})
export class PomodoroRewardsDialog {
  private readonly dialogRef = inject(MatDialogRef<PomodoroRewardsDialog>);
  private readonly rewardRates = inject(PomodoroRewardRateService);
  private readonly snackBar = inject(SnackBarService);
  private readonly stored = inject<PomodoroRewardRates>(MAT_DIALOG_DATA);

  readonly labels = ENGAGEMENT_TYPE_LABELS;
  readonly isSaving = signal(false);

  readonly model = signal<RewardRatesModel>({ ...this.stored });

  readonly ratesForm = form(this.model, (path) => {
    moneyAmount(path[EngagementType.WORK], 'Work reward');
    moneyAmount(path[EngagementType.STUDY], 'Study reward');
  });

  async save(): Promise<void> {
    const rates = this.model();
    if (this.ratesForm().invalid() || this.isSaving() || !this.isFilledIn(rates)) {
      return;
    }

    this.isSaving.set(true);
    try {
      await this.rewardRates.saveRates(this.changed(rates));
      this.snackBar.show('Pomodoro rewards saved.');
      this.dialogRef.close();
    } catch (error) {
      this.snackBar.error(error, 'Failed to save pomodoro rewards.');
    } finally {
      this.isSaving.set(false);
    }
  }

  cancel(): void {
    this.dialogRef.close();
  }

  // Another tab may have saved the other rate while this dialog was open.
  private changed(rates: PomodoroRewardRates): Partial<PomodoroRewardRates> {
    return Object.fromEntries(
      Object.values(EngagementType)
        .filter((type) => rates[type] !== this.stored[type])
        .map((type) => [type, rates[type]]),
    );
  }

  // The form's required() rule already guarantees this; the guard narrows the type.
  private isFilledIn(rates: RewardRatesModel): rates is PomodoroRewardRates {
    return Object.values(EngagementType).every(
      (type) => typeof rates[type] === 'number' && Number.isFinite(rates[type]),
    );
  }
}
