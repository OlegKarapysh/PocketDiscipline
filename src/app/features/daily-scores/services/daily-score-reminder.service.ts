import { Service, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BrowserNotificationService } from '../../../core/services/browser-notification.service';
import { DailyScoreReminderSettingService } from './daily-score-reminder-setting.service';
import { DailyScoresService } from './daily-scores.service';

const REMINDER_HOUR = 21;
const REMINDER_MINUTE = 30;

@Service()
export class DailyScoreReminderService {
  private readonly notifications = inject(BrowserNotificationService);
  private readonly dailyScoresService = inject(DailyScoresService);
  private readonly setting = inject(DailyScoreReminderSettingService);
  readonly time = `${REMINDER_HOUR}:${REMINDER_MINUTE}`;

  private timerId: ReturnType<typeof setTimeout> | null = null;

  /**
   * Checks every day at 21:30 whether today has a score. Asks for no permission: until the user allows
   * notifications the check shows nothing, and once they do the next one works without a restart. The same
   * goes for turning the reminder off and on in Settings.
   */
  scheduleDailyReminder(): void {
    if (this.timerId) {
      clearTimeout(this.timerId);
    }

    const now = new Date();
    const reminderTime = new Date(now);
    reminderTime.setHours(REMINDER_HOUR, REMINDER_MINUTE, 0, 0);

    // >= not >: the timer can fire exactly on the deadline, and a strict > would then re-arm
    // with a 0ms delay and fire a duplicate reminder instead of rolling to tomorrow.
    if (now.getTime() >= reminderTime.getTime()) {
      reminderTime.setDate(reminderTime.getDate() + 1);
    }

    this.timerId = setTimeout(async () => {
      await this.notifyIfScoreMissing();
      this.scheduleDailyReminder();
    }, reminderTime.getTime() - now.getTime());
  }

  private async notifyIfScoreMissing(): Promise<void> {
    if (!this.setting.enabled()) return;

    try {
      const score = await firstValueFrom(this.dailyScoresService.getTodayScore());
      if (!score) {
        await this.notifications.show('Pocket Discipline', {
          body: 'Time to set your daily score!',
          icon: 'icons/icon-192x192.png',
          page: 'daily-scores',
        });
      }
    } catch (e) {
      console.error('Failed to check today score for notification', e);
    }
  }
}
