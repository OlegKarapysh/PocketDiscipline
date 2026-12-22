import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import type { VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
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
  let reloadTapped: Subject<void>;
  let updates: { isEnabled: boolean; versionUpdates: Subject<VersionEvent>; checkForUpdate: ReturnType<typeof vi.fn> };
  let snackBar: { offer: ReturnType<typeof vi.fn> };

  const watch = () => {
    TestBed.inject(AppUpdateService).watch();
  };

  beforeEach(() => {
    page = new FakeDocument();
    versionUpdates = new Subject();
    reloadTapped = new Subject();
    updates = { isEnabled: true, versionUpdates, checkForUpdate: vi.fn().mockResolvedValue(false) };
    snackBar = { offer: vi.fn(() => reloadTapped) };
    TestBed.configureTestingModule({
      providers: [
        { provide: DOCUMENT, useValue: page },
        { provide: SwUpdate, useValue: updates },
        { provide: SnackBarService, useValue: snackBar },
      ],
    });
  });

  it('should offer a reload once a new version is ready, and reload only when it is tapped', () => {
    watch();
    versionUpdates.next(READY);

    expect(snackBar.offer).toHaveBeenCalledWith(expect.any(String), 'Reload');
    expect(page.location.reload).not.toHaveBeenCalled();

    reloadTapped.next();

    expect(page.location.reload).toHaveBeenCalledTimes(1);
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
    updates.checkForUpdate.mockRejectedValueOnce(new Error('offline'));
    watch();

    page.become('visible');
    await Promise.resolve();
    page.become('visible');

    expect(updates.checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it('should do nothing where there is no service worker', () => {
    updates.isEnabled = false;
    watch();

    page.become('visible');

    expect(updates.checkForUpdate).not.toHaveBeenCalled();
  });
});
