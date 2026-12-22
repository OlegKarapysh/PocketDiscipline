import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { EventBusService } from './core/services/event-bus.service';
import { AppUpdateService } from './shared/services/app-update.service';
import { StoragePersistenceService } from './core/services/storage-persistence.service';
import { DailyScoreReminderService } from './features/daily-scores/services/daily-score-reminder.service';
import { QuickSpendDialog } from './features/rewards/components/quick-spend-dialog/quick-spend-dialog';

describe('App', () => {
  let reminder: { scheduleDailyReminder: ReturnType<typeof vi.fn> };
  let appUpdate: { watch: ReturnType<typeof vi.fn> };
  let dialog: { open: ReturnType<typeof vi.fn> };
  let storagePersistence: { protect: ReturnType<typeof vi.fn> };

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

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        { provide: DailyScoreReminderService, useValue: reminder },
        { provide: AppUpdateService, useValue: appUpdate },
        { provide: MatDialog, useValue: dialog },
        { provide: StoragePersistenceService, useValue: storagePersistence },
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

  it('should open Quick spend when it is requested from anywhere in the app', async () => {
    start();

    TestBed.inject(EventBusService).emit({ type: 'REQUEST_QUICK_SPEND' });

    await vi.waitFor(() => {
      expect(dialog.open).toHaveBeenCalledWith(QuickSpendDialog, expect.anything());
    });
  });
});
