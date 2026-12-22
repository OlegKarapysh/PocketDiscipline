import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { SwPush } from '@angular/service-worker';
import { Subject } from 'rxjs';
import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmService } from './confirm.service';
import { NotificationTapService } from './notification-tap.service';

// Saves what its dialog returns for as long as it is on screen, as the goal and category pages do.
@Component({ template: '' })
class PageWithDialog {
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);
  isSaved = false;

  openDialog(): void {
    this.confirm
      .ask({ title: 'Delete goal', message: 'Delete this goal?' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.isSaved = true;
      });
  }
}

describe('NotificationTapService', () => {
  let notificationClicks: Subject<{ action: string; notification: NotificationOptions & { title: string } }>;
  let router: Router;
  let page: PageWithDialog;
  let hasFocus: MockInstance<() => boolean>;

  const tap = (data?: unknown) => {
    notificationClicks.next({ action: '', notification: { title: 'Pocket Discipline', data } });
  };

  const comeToFront = () => {
    hasFocus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    notificationClicks = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'tasks', component: PageWithDialog },
          { path: 'daily-scores', children: [] },
        ]),
        { provide: SwPush, useValue: { notificationClicks } },
      ],
    });
    router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create();
    page = await harness.navigateByUrl('/tasks', PageWithDialog);
    TestBed.inject(NotificationTapService).watch();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should open the page the tapped notification is about', async () => {
    tap({ page: 'daily-scores' });
    await vi.runAllTimersAsync();

    expect(router.url).toBe('/daily-scores');
  });

  it('should open the page in a tab that comes to the front just after the tap', async () => {
    hasFocus.mockReturnValue(false);

    tap({ page: 'daily-scores' });
    await vi.advanceTimersByTimeAsync(100);
    expect(router.url).toBe('/tasks');
    comeToFront();
    await vi.runAllTimersAsync();

    expect(router.url).toBe('/daily-scores');
  });

  it('should leave a tab that stays in the background alone, also when the user returns to it later', async () => {
    hasFocus.mockReturnValue(false);

    tap({ page: 'daily-scores' });
    await vi.runAllTimersAsync();
    comeToFront();
    await vi.runAllTimersAsync();

    expect(router.url).toBe('/tasks');
  });

  it('should stay on the page while a dialog is open, so the page can save what the dialog returns', async () => {
    page.openDialog();

    tap({ page: 'daily-scores' });
    await vi.runAllTimersAsync();
    TestBed.inject(MatDialog).openDialogs[0].close(true);
    await vi.runAllTimersAsync();

    expect(page.isSaved).toBe(true);
    expect(router.url).toBe('/tasks');
  });

  it.each([undefined, null, {}, { page: 42 }])('should stay on the page when the data is %j', async (data) => {
    tap(data);
    await vi.runAllTimersAsync();

    expect(router.url).toBe('/tasks');
  });
});
