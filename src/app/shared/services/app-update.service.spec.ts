import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { SwUpdate } from '@angular/service-worker';
import type { VersionEvent } from '@angular/service-worker';
import type { Observable } from 'rxjs';
import { Subject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppUpdateService } from './app-update.service';
import { SnackBarService } from './snack-bar.service';

const READY: VersionEvent = { type: 'VERSION_READY', currentVersion: { hash: 'a' }, latestVersion: { hash: 'b' } };

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';
  readonly location = { reload: vi.fn() };
  querySelectorAll = () => [];

  become(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

describe('AppUpdateService', () => {
  let page: FakeDocument;
  let versionUpdates: Subject<VersionEvent>;
  let offers: Subject<void>[];
  let dialog: { afterAllClosed: Observable<void> };
  let updates: { isEnabled: boolean; versionUpdates: Subject<VersionEvent>; checkForUpdate: ReturnType<typeof vi.fn> };
  let snackBar: { offer: ReturnType<typeof vi.fn> };

  const watch = () => {
    TestBed.inject(AppUpdateService).watch();
  };

  beforeEach(() => {
    page = new FakeDocument();
    versionUpdates = new Subject();
    offers = [];
    dialog = { afterAllClosed: of(undefined) };
    updates = { isEnabled: true, versionUpdates, checkForUpdate: vi.fn().mockResolvedValue(false) };
    snackBar = {
      offer: vi.fn(() => {
        const offer = new Subject<void>();
        offers.push(offer);
        return offer;
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: DOCUMENT, useValue: page },
        { provide: SwUpdate, useValue: updates },
        { provide: MatDialog, useValue: dialog },
        { provide: SnackBarService, useValue: snackBar },
      ],
    });
  });

  it('should offer a reload once a new version is ready, and reload only when it is tapped', () => {
    watch();
    versionUpdates.next(READY);

    expect(snackBar.offer).toHaveBeenCalledWith(expect.any(String), 'Reload');
    expect(page.location.reload).not.toHaveBeenCalled();

    offers[0].next();

    expect(page.location.reload).toHaveBeenCalledTimes(1);
  });

  it('should offer the reload again on the next resume after another toast replaced it', () => {
    watch();
    versionUpdates.next(READY);
    offers[0].complete();
    expect(snackBar.offer).toHaveBeenCalledTimes(1);

    page.become('visible');
    expect(snackBar.offer).toHaveBeenCalledTimes(2);

    offers[1].next();
    expect(page.location.reload).toHaveBeenCalledTimes(1);
  });

  it('should leave an offer that is still on screen alone when the app is resumed', () => {
    watch();
    versionUpdates.next(READY);

    page.become('visible');

    expect(snackBar.offer).toHaveBeenCalledTimes(1);
  });

  it('should offer nothing on a resume while no new version is ready', () => {
    watch();

    page.become('visible');

    expect(snackBar.offer).not.toHaveBeenCalled();
  });

  it('should hold the offer back until the open dialogs are closed', () => {
    const allClosed = new Subject<void>();
    dialog.afterAllClosed = allClosed;
    watch();
    versionUpdates.next(READY);
    expect(snackBar.offer).not.toHaveBeenCalled();

    allClosed.next();

    expect(snackBar.offer).toHaveBeenCalledTimes(1);
  });

  it('should say nothing while a new version is still downloading', () => {
    watch();
    versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'b' } });

    expect(snackBar.offer).not.toHaveBeenCalled();
  });

  it('should look for a new version when the app comes back from the background', () => {
    watch();

    page.become('hidden');
    expect(updates.checkForUpdate).not.toHaveBeenCalled();

    page.become('visible');
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('should keep checking after a check fails offline', async () => {
    // Not a mock: one handles the rejections it returns, which would hide an unhandled one from Vitest.
    let checks = 0;
    Object.assign(updates, {
      checkForUpdate: () => {
        checks++;
        return Promise.reject(new Error('offline'));
      },
    });
    watch();

    page.become('visible');
    await new Promise((resolve) => setTimeout(resolve));
    page.become('visible');
    await new Promise((resolve) => setTimeout(resolve));

    expect(checks).toBe(2);
  });

  it('should do nothing where there is no service worker', () => {
    updates.isEnabled = false;
    watch();

    page.become('visible');

    expect(updates.checkForUpdate).not.toHaveBeenCalled();
  });
});
