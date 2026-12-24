import type { OnInit } from '@angular/core';
import { Component, inject, injectAsync } from '@angular/core';
import { Layout } from './shared/components/layout/layout';
import { AppUpdateService } from './shared/services/app-update.service';
import { NotificationTapService } from './shared/services/notification-tap.service';
import { StoragePersistenceService } from './core/services/storage-persistence.service';
import { DailyScoreReminderService } from './features/daily-scores/services/daily-score-reminder.service';
import { PomodoroStorageService } from './features/pomodoro/services/pomodoro-storage.service';
import { QuickSpendEventService } from './features/rewards/services/quick-spend-event.service';

@Component({
  imports: [Layout],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App implements OnInit {
  private readonly appUpdate = inject(AppUpdateService);
  private readonly dailyScoreReminderService = inject(DailyScoreReminderService);
  private readonly notificationTap = inject(NotificationTapService);
  private readonly pomodoroStorage = inject(PomodoroStorageService);
  private readonly quickSpendEventService = inject(QuickSpendEventService);
  private readonly storagePersistence = inject(StoragePersistenceService);
  // Lazy so the timer and the dialog it opens stay out of the initial bundle.
  private readonly pomodoroTimer = injectAsync(() =>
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

  // Creating the timer resumes a session left running and pays one that ended while the app was closed,
  // rather than leaving both until a page that uses the timer opens. With no such session it is left to that
  // page: the timer reads the stored sessions only once, so one created now would miss a session that
  // another tab starts in the meantime.
  private async restorePomodoroSession(): Promise<void> {
    try {
      const sessions = await this.pomodoroStorage.getActiveSessions();
      if (sessions.length > 0) await this.pomodoroTimer();
    } catch (e) {
      console.error('Failed to restore the pomodoro session at startup', e);
    }
  }
}
