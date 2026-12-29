import { Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import type { Observable } from 'rxjs';
import { EMPTY, catchError, filter, from, map, of, switchMap } from 'rxjs';
import { Amount } from '../../shared/components/amount/amount';
import { ListRow } from '../../shared/components/list-row/list-row';
import { PageHeader } from '../../shared/components/page-header/page-header';
import { SectionCard } from '../../shared/components/section-card/section-card';
import { ConfirmService } from '../../shared/services/confirm.service';
import { SnackBarService } from '../../shared/services/snack-bar.service';
import { MONEY_FORMAT } from '../../shared/constants/money-format.const';
import { UserService } from '../../core/services/user.service';
import type { User } from '../../core/models/user.model';
import { DailyScoreReminderToggle } from '../daily-scores/components/daily-score-reminder-toggle/daily-score-reminder-toggle';
import { DatabasePurgeService } from './services/database-purge.service';
import { BalanceSetupDialog } from './components/balance-setup-dialog/balance-setup-dialog';
import { PomodoroRewardsDialog } from '../pomodoro/components/pomodoro-rewards-dialog/pomodoro-rewards-dialog';
import { ENGAGEMENT_TYPE_LABELS } from '../pomodoro/constants/engagement-type-labels.const';
import type { PomodoroRewardRates } from '../pomodoro/models/pomodoro-reward-rates.type';
import { PomodoroRewardRateService } from '../pomodoro/services/pomodoro-reward-rate.service';
import { BackupCard } from '../backup/components/backup-card/backup-card';

const LOAD_REWARDS_FAILED = 'Could not load your pomodoro rewards.';

@Component({
  imports: [Amount, BackupCard, DailyScoreReminderToggle, ListRow, PageHeader, SectionCard],
  selector: 'app-settings',
  styleUrl: './settings.scss',
  templateUrl: './settings.html',
})
export class Settings {
  private readonly confirmService = inject(ConfirmService);
  private readonly purgeService = inject(DatabasePurgeService);
  private readonly userService = inject(UserService);
  private readonly rewardRates = inject(PomodoroRewardRateService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(SnackBarService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly user = toSignal(
    (from(this.userService.user$) as Observable<User | undefined>).pipe(
      catchError((err: unknown) => {
        this.snackBar.error(err, 'Failed to load balance');
        return EMPTY;
      }),
    ),
  );

  readonly canSetUpBalance = computed(() => {
    const user = this.user();
    return user !== undefined && user.balanceSetUpAt === undefined;
  });

  readonly engagementLabels = ENGAGEMENT_TYPE_LABELS;

  readonly pomodoroRewards = toSignal(
    from(this.rewardRates.rates$).pipe(
      catchError(() => {
        this.snackBar.show(LOAD_REWARDS_FAILED);
        return of(undefined);
      }),
    ),
  );

  editPomodoroRewards(): void {
    // Read on the tap: the row may still be waiting for the rates, or have lost them to a failed read.
    from(this.rewardRates.getRates())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rates) => {
          // A double tap reads twice, and by the second answer the dialog is open.
          if (this.dialog.openDialogs.length > 0) return;
          this.dialog.open<PomodoroRewardsDialog, PomodoroRewardRates>(PomodoroRewardsDialog, {
            data: rates,
            width: '400px',
          });
        },
        error: () => {
          this.snackBar.show(LOAD_REWARDS_FAILED);
        },
      });
  }

  setUpBalance(): void {
    const current = this.user()?.balance ?? 0;
    this.dialog
      .open<BalanceSetupDialog, number, number>(BalanceSetupDialog, { data: current, width: '400px' })
      .afterClosed()
      .pipe(
        filter((amount): amount is number => amount !== undefined),
        switchMap((amount) =>
          this.confirmService
            .ask({
              title: 'Set up balance',
              message:
                `Your balance changes from ${MONEY_FORMAT.format(current)} ₴ to ${MONEY_FORMAT.format(amount)} ₴. ` +
                'You can set up the balance only once, until you delete all data.',
              confirmText: 'Set balance',
              cancelText: 'Cancel',
            })
            .pipe(map(() => amount)),
        ),
        switchMap((amount) => from(this.userService.setUpBalance(amount)).pipe(map(() => amount))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (amount) => {
          this.snackBar.show(`Balance set to ${MONEY_FORMAT.format(amount)} ₴.`);
        },
        error: (e: unknown) => {
          this.snackBar.error(e, 'Failed to set up the balance.');
        },
      });
  }

  confirmPurge(): void {
    this.confirmService
      .ask({
        title: 'Delete all data',
        message:
          'This permanently deletes all data in the app and restores the defaults. It cannot be undone. ' +
          'Backup files are kept, including the ones in Google Drive.',
        confirmText: 'Delete',
        cancelText: 'Cancel',
        isDestructive: true,
      })
      .pipe(
        switchMap(() => from(this.purgeService.purge())),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.snackBar.show('All data deleted.');
          void this.router.navigate(['/']);
        },
        error: (e: unknown) => {
          this.snackBar.error(e, 'Failed to delete the data.');
        },
      });
  }
}
