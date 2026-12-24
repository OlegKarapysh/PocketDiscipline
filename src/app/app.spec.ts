import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { EngagementType } from './core/models/engagement-type.enum';
import { PomodoroSessionStatus } from './core/models/pomodoro-session-status.enum';
import { CURRENT_USER_ID } from './core/models/user.model';
import { EventBusService } from './core/services/event-bus.service';
import { NotificationTapService } from './shared/services/notification-tap.service';
import { AppUpdateService } from './shared/services/app-update.service';
import { StoragePersistenceService } from './core/services/storage-persistence.service';
import { DailyScoreReminderService } from './features/daily-scores/services/daily-score-reminder.service';
import { PomodoroStorageService } from './features/pomodoro/services/pomodoro-storage.service';
import { PomodoroTimerService } from './features/pomodoro/services/pomodoro-timer.service';
import { QuickSpendDialog } from './features/rewards/components/quick-spend-dialog/quick-spend-dialog';
import { openEmptyDb } from './shared/testing/empty-db';

describe('App', () => {
  let reminder: { scheduleDailyReminder: ReturnType<typeof vi.fn> };
  let appUpdate: { watch: ReturnType<typeof vi.fn> };
  let dialog: { open: ReturnType<typeof vi.fn> };
  let storagePersistence: { protect: ReturnType<typeof vi.fn> };
  let notificationTap: { watch: ReturnType<typeof vi.fn> };
  let pomodoroStorage: { getActiveSessions: ReturnType<typeof vi.fn> };

  const start = () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(async () => {
    reminder = { scheduleDailyReminder: vi.fn() };
    appUpdate = { watch: vi.fn() };
    dialog = { open: vi.fn() };
    storagePersistence = { protect: vi.fn().mockResolvedValue(undefined) };
    notificationTap = { watch: vi.fn() };
    pomodoroStorage = { getActiveSessions: vi.fn().mockResolvedValue([]) };

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        { provide: DailyScoreReminderService, useValue: reminder },
        { provide: AppUpdateService, useValue: appUpdate },
        { provide: MatDialog, useValue: dialog },
        { provide: StoragePersistenceService, useValue: storagePersistence },
        { provide: NotificationTapService, useValue: notificationTap },
        { provide: PomodoroStorageService, useValue: pomodoroStorage },
        { provide: PomodoroTimerService, useValue: {} },
      ],
    }).compileComponents();
  });

  it('should render the app shell with the routed page inside it', () => {
    const element = start().nativeElement as HTMLElement;

    expect(element.querySelector('app-layout router-outlet')).not.toBeNull();
  });

  it('should start the daily score reminder on startup', () => {
    expect(reminder.scheduleDailyReminder).not.toHaveBeenCalled();

    start();

    expect(reminder.scheduleDailyReminder).toHaveBeenCalledTimes(1);
  });

  it('should watch for new versions on startup', () => {
    expect(appUpdate.watch).not.toHaveBeenCalled();

    start();

    expect(appUpdate.watch).toHaveBeenCalledTimes(1);
  });

  it('should protect stored data from eviction on startup', () => {
    expect(storagePersistence.protect).not.toHaveBeenCalled();

    start();

    expect(storagePersistence.protect).toHaveBeenCalledTimes(1);
  });

  it('should watch for taps on notifications on startup', () => {
    expect(notificationTap.watch).not.toHaveBeenCalled();

    start();

    expect(notificationTap.watch).toHaveBeenCalledTimes(1);
  });

  it('should pay a pomodoro that ended while the app was closed, whichever page opens', async () => {
    TestBed.overrideProvider(PomodoroStorageService, { useFactory: () => new PomodoroStorageService(), deps: [] });
    TestBed.overrideProvider(PomodoroTimerService, { useFactory: () => new PomodoroTimerService(), deps: [] });
    dialog.open.mockReturnValue({ afterClosed: () => of(undefined) });
    const db = await openEmptyDb();
    await db.pomodoroSessions.add({
      id: 'left-running',
      durationMinutes: 25,
      engagementType: EngagementType.WORK,
      startTime: Date.now() - 60 * 60 * 1000,
      status: PomodoroSessionStatus.ACTIVE,
    });

    start();

    await vi.waitFor(async () => {
      expect(await db.users.get(CURRENT_USER_ID)).toMatchObject({ balance: 100 });
    });
    expect(await db.pomodoroSessions.get('left-running')).toMatchObject({
      status: PomodoroSessionStatus.COMPLETED,
      rewardEarned: 100,
    });
  });

  // Created now, it would miss a session that another tab starts before this one opens the Pomodoro page.
  it('should not create the pomodoro timer when no session is waiting', async () => {
    const createTimer = vi.fn(() => ({}));
    TestBed.overrideProvider(PomodoroTimerService, { useFactory: createTimer, deps: [] });

    await start().whenStable();
    // The import the app would load the timer with, already resolved.
    await import('./features/pomodoro/services/pomodoro-timer.service');
    expect(pomodoroStorage.getActiveSessions).toHaveBeenCalled();
    // A macrotask runs only after every promise callback the app queued above.
    await new Promise((resolve) => setTimeout(resolve));

    expect(createTimer).not.toHaveBeenCalled();
  });

  it('should open Quick spend when it is requested from anywhere in the app', async () => {
    start();

    TestBed.inject(EventBusService).emit({ type: 'REQUEST_QUICK_SPEND' });

    await vi.waitFor(() => {
      expect(dialog.open).toHaveBeenCalledWith(QuickSpendDialog, expect.anything());
    });
  });
});
