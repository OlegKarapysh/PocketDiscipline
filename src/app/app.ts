import type { OnInit } from '@angular/core';
import { Component, inject, injectAsync } from '@angular/core';
import { Layout } from './shared/components/layout/layout';
import { AppUpdateService } from './shared/services/app-update.service';
import { NotificationTapService } from './shared/services/notification-tap.service';
import { StoragePersistenceService } from './core/services/storage-persistence.service';
import { DailyScoreReminderService } from './features/daily-scores/services/daily-score-reminder.service';
import { QuickSpendEventService } from './features/rewards/services/quick-spend-event.service';

@Component({
  imports: [Layout],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App implements OnInit {
  private appUpdate = inject(AppUpdateService);
  private dailyScoreReminderService = inject(DailyScoreReminderService);
  private notificationTap = inject(NotificationTapService);
  private quickSpendEventService = inject(QuickSpendEventService);
  private storagePersistence = inject(StoragePersistenceService);
  // Lazy so the timer and the dialog it opens stay out of the initial bundle.
  private pomodoroTimer = injectAsync(() =>
    import('./features/pomodoro/services/pomodoro-timer.service').then((m) => m.PomodoroTimerService),
  );

  ngOnInit() {
    this.dailyScoreReminderService.scheduleDailyReminder();
    this.quickSpendEventService.initialize();
    void this.storagePersistence.protect();
    this.appUpdate.watch();
    this.notificationTap.watch();
    void this.restorePomodoroSession();
  }

  // Creating the timer resumes a session left running and pays one that ended while the app was closed.
  // Without this both would wait until the user opens the Pomodoro page.
  private async restorePomodoroSession(): Promise<void> {
    try {
      await this.pomodoroTimer();
    } catch (e) {
      console.error('Failed to restore the pomodoro session at startup', e);
    }
  }
}
