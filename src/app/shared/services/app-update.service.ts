import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { filter, fromEvent, switchMap } from 'rxjs';
import { SnackBarService } from './snack-bar.service';

@Service()
export class AppUpdateService {
  private readonly updates = inject(SwUpdate);
  private readonly snackBar = inject(SnackBarService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  /** Offers a reload whenever a new version of the app has been downloaded. */
  watch(): void {
    if (!this.updates.isEnabled) return;

    this.updates.versionUpdates
      .pipe(
        filter((event) => event.type === 'VERSION_READY'),
        switchMap(() => this.snackBar.offer('A new version is ready.', 'Reload')),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.document.location.reload();
      });

    // The service worker looks for a new version only when a page loads, and an installed app can be
    // resumed from the background for days without loading one.
    fromEvent(this.document, 'visibilitychange')
      .pipe(
        filter(() => this.document.visibilityState === 'visible'),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.updates.checkForUpdate().catch(() => {
          // Offline; the next resume checks again.
        });
      });
  }
}
