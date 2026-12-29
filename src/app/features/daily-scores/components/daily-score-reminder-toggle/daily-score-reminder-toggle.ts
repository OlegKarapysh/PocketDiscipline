import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { MatSlideToggleChange } from '@angular/material/slide-toggle';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { BrowserNotificationService } from '../../../../core/services/browser-notification.service';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { DailyScoreReminderSettingService } from '../../services/daily-score-reminder-setting.service';
import { DailyScoreReminderService } from '../../services/daily-score-reminder.service';

@Component({
  selector: 'app-daily-score-reminder-toggle',
  imports: [MatSlideToggleModule],
  templateUrl: './daily-score-reminder-toggle.html',
  styleUrl: './daily-score-reminder-toggle.scss',
})
export class DailyScoreReminderToggle {
  private readonly notifications = inject(BrowserNotificationService);
  private readonly setting = inject(DailyScoreReminderSettingService);
  private readonly snackBar = inject(SnackBarService);
  private readonly time = inject(DailyScoreReminderService).time;
  private readonly permission = signal(this.notifications.permission);

  readonly on = computed(() => this.permission() === 'granted' && this.setting.enabled());
  readonly locked = computed(() => this.permission() === undefined || this.permission() === 'denied');
  readonly hint = computed(() => {
    switch (this.permission()) {
      case undefined:
        return "This browser can't show notifications.";
      case 'denied':
        return 'Notifications are blocked. You can allow them in your browser settings.';
      default:
        return `Comes at ${this.time} while the app is open, unless the day already has a score.`;
    }
  });

  constructor() {
    // The hint sends people to the browser's settings, so this page has to notice what they change there.
    this.notifications.permissionChanges$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.permission.set(this.notifications.permission);
    });
  }

  async change({ checked, source }: MatSlideToggleChange): Promise<void> {
    if (!checked || this.permission() === 'granted') {
      this.setting.setEnabled(checked);
      return;
    }

    // The tap has moved the switch, but no reminder comes until the browser allows it. `on` is still false,
    // so its binding would not move the switch back.
    source.checked = false;
    const granted = await this.notifications.requestPermission();
    this.permission.set(this.notifications.permission);
    if (granted) this.setting.setEnabled(true);
    else if (!this.locked()) this.snackBar.show('Reminder not turned on.');
  }
}
