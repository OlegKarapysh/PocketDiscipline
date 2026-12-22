import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import type { Observable } from 'rxjs';
import { filter, fromEvent, map, merge, of, switchMap, take, takeUntil, timer } from 'rxjs';

// A tab that is not in front this long after a tap is not the one the tap brought forward.
const FOCUS_WAIT_MS = 1000;

@Service()
export class NotificationTapService {
  private readonly push = inject(SwPush);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView ?? window;
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Opens the page a tapped notification is about when the app is already running. When it is not, the
   * service worker opens the app on that page itself (see `BrowserNotificationService`). While a dialog
   * is open the app only comes to the front: the page under the dialog saves what the user enters in it.
   */
  watch(): void {
    this.push.notificationClicks
      .pipe(
        map(({ notification }): unknown => notification.data),
        filter((data) => this.hasPage(data)),
        // The service worker brings one tab to the front, but tells every open tab about the tap.
        switchMap(({ page }) => this.inFront().pipe(map(() => page))),
        filter(() => this.dialog.openDialogs.length === 0),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => void this.router.navigateByUrl(page));
  }

  // The message about the tap can arrive before the focus does.
  private inFront(): Observable<unknown> {
    return merge(of(undefined), fromEvent(this.window, 'focus')).pipe(
      filter(() => this.document.hasFocus()),
      take(1),
      takeUntil(timer(FOCUS_WAIT_MS)),
    );
  }

  private hasPage(data: unknown): data is { page: string } {
    return typeof data === 'object' && data !== null && 'page' in data && typeof data.page === 'string';
  }
}
