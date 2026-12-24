import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import type { Observable } from 'rxjs';
import { EMPTY, catchError, filter, from, map, switchMap } from 'rxjs';
import { PageHeader } from '../../shared/components/page-header/page-header';
import { ConfirmService } from '../../shared/services/confirm.service';
import { SnackBarService } from '../../shared/services/snack-bar.service';
import { MONEY_FORMAT } from '../../shared/constants/money-format.const';
import { BrowserNotificationService } from '../../core/services/browser-notification.service';
import { UserService } from '../../core/services/user.service';
import type { User } from '../../core/models/user.model';
import { DailyScoreReminderService } from '../daily-scores/services/daily-score-reminder.service';
import { DatabasePurgeService } from './services/database-purge.service';
import { BalanceSetupDialog } from './components/balance-setup-dialog/balance-setup-dialog';
import { PomodoroRewardSettings } from '../pomodoro/components/pomodoro-reward-settings/pomodoro-reward-settings';

import { BackupCard } from '../backup/components/backup-card/backup-card';

@Component({
  imports: [RouterLink, MatButtonModule, MatIconModule, PageHeader, PomodoroRewardSettings, BackupCard],
  selector: 'app-settings',
  styleUrl: './settings.scss',
  templateUrl: './settings.html',
})
export class Settings {
  private readonly notifications = inject(BrowserNotificationService);
  private readonly reminder = inject(DailyScoreReminderService);
  private readonly confirmService = inject(ConfirmService);
  private readonly purgeService = inject(DatabasePurgeService);
  private readonly userService = inject(UserService);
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

  readonly canTurnOnReminder = signal(this.notifications.canAsk);

  async turnOnReminder(): Promise<void> {
    const granted = await this.notifications.requestPermission();
    this.canTurnOnReminder.set(this.notifications.canAsk);
    if (granted) {
      this.snackBar.show(`Reminder on. It comes at ${this.reminder.time} while the app is open.`);
    } else if (this.canTurnOnReminder()) {
      this.snackBar.show('Reminder not turned on.');
    } else {
      this.snackBar.show('Notifications are off. You can allow them in your browser settings.');
    }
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
                'You can set up the balance only once, until the database is purged.',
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
        title: 'Purge database',
        message: 'This permanently deletes all your data and restores the defaults. It cannot be undone.',
        confirmText: 'Purge',
        cancelText: 'Cancel',
        isDestructive: true,
      })
      .pipe(
        switchMap(() => from(this.purgeService.purge())),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.snackBar.show('Database purged.');
          void this.router.navigate(['/']);
        },
        error: (e: unknown) => {
          this.snackBar.error(e, 'Failed to purge database.');
        },
      });
  }
}
