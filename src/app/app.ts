import type { OnInit } from '@angular/core';
import { Component, inject } from '@angular/core';
import { Layout } from './shared/components/layout/layout';
import { AppUpdateService } from './shared/services/app-update.service';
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
  private quickSpendEventService = inject(QuickSpendEventService);
  private storagePersistence = inject(StoragePersistenceService);

  ngOnInit() {
    this.dailyScoreReminderService.scheduleDailyReminder();
    this.quickSpendEventService.initialize();
    void this.storagePersistence.protect();
    this.appUpdate.watch();
  }
}
