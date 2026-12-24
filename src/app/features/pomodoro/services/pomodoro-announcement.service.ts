import { Service, inject } from '@angular/core';
import type { EngagementType } from '../../../core/models/engagement-type.enum';
import { BrowserNotificationService } from '../../../core/services/browser-notification.service';
import { MONEY_FORMAT } from '../../../shared/constants/money-format.const';
import { CelebrationService } from '../../../shared/services/celebration.service';

const COMPLETION_TITLE = 'Pomodoro complete';
const NOTIFICATION_TAG = 'pomodoro';

/** Tells the user that a session was completed and paid. */
@Service()
export class PomodoroAnnouncementService {
  private readonly notifications = inject(BrowserNotificationService);
  private readonly celebration = inject(CelebrationService);

  /** Never rejects: the session is already paid, so a notification that fails is only logged. */
  async notify(reward: number, type: EngagementType): Promise<void> {
    try {
      await this.notifications.show(COMPLETION_TITLE, {
        body: `You earned ${MONEY_FORMAT.format(reward)} ₴ for your ${type} session.`,
        icon: 'icons/icon-192x192.png',
        page: 'pomodoro',
        tag: NOTIFICATION_TAG,
      });
    } catch (err: unknown) {
      console.error('Failed to show notification:', err);
    }
  }

  celebrate(reward: number, type: EngagementType): void {
    this.celebration
      .show({
        title: COMPLETION_TITLE,
        subtitle: `Great job focusing on your ${type} session.`,
        amount: reward,
      })
      .subscribe();
  }

  /** Closes the notification once the user is back in the app. Never rejects. */
  async closeNotification(): Promise<void> {
    try {
      await this.notifications.close(NOTIFICATION_TAG);
    } catch (err: unknown) {
      console.error('Failed to close the completion notification:', err);
    }
  }
}
