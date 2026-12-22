import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { SwUpdate } from '@angular/service-worker';
import { exhaustMap, filter, fromEvent, merge, share, switchMap, take, tap } from 'rxjs';
import { SnackBarService } from './snack-bar.service';

@Service()
export class AppUpdateService {
  private readonly updates = inject(SwUpdate);
  private readonly snackBar = inject(SnackBarService);
  private readonly dialog = inject(MatDialog);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private isReady = false;

  /**
   * Offers a reload once a new version of the app has been downloaded, and again each time the app comes
   * back from the background until the user takes it.
   */
  watch(): void {
    if (!this.updates.isEnabled) return;

    const resumed$ = fromEvent(this.document, 'visibilitychange').pipe(
      filter(() => this.document.visibilityState === 'visible'),
      share(),
    );
    const ready$ = this.updates.versionUpdates.pipe(
      filter((event) => event.type === 'VERSION_READY'),
      tap(() => {
        this.isReady = true;
      }),
    );

    // The service worker announces each version only once, but any other toast replaces the offer.
    merge(ready$, resumed$.pipe(filter(() => this.isReady)))
      .pipe(
        // Ignores a resume while the offer is still on screen: its stream completes when it closes.
        exhaustMap(() =>
          // A reload would discard what the user is typing into an open dialog.
          this.dialog.afterAllClosed.pipe(
            take(1),
            switchMap(() => this.snackBar.offer('A new version is ready.', 'Reload')),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.document.location.reload();
      });

    // The service worker looks for a new version only when a page loads, and an installed app can be
    // resumed from the background for days without loading one.
    resumed$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.updates.checkForUpdate().catch(() => {
        // Offline; the next resume checks again.
      });
    });
  }
}
