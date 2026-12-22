import { DestroyRef, Service, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import { filter, map } from 'rxjs';

@Service()
export class NotificationTapService {
  private readonly push = inject(SwPush);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Opens the page a tapped notification is about when the app is already running. When it is not, the
   * service worker opens the app on that page itself (see `BrowserNotificationService`).
   */
  watch(): void {
    this.push.notificationClicks
      .pipe(
        map(({ notification }): unknown => notification.data),
        filter((data) => this.hasPage(data)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ page }) => void this.router.navigateByUrl(page));
  }

  private hasPage(data: unknown): data is { page: string } {
    return typeof data === 'object' && data !== null && 'page' in data && typeof data.page === 'string';
  }
}
