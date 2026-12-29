import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserNotificationService } from '../../../../core/services/browser-notification.service';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { DailyScoreReminderSettingService } from '../../services/daily-score-reminder-setting.service';
import { DailyScoreReminderService } from '../../services/daily-score-reminder.service';
import { DailyScoreReminderToggle } from './daily-score-reminder-toggle';

describe('DailyScoreReminderToggle', () => {
  let fixture: ComponentFixture<DailyScoreReminderToggle>;
  let notifications: {
    permission: NotificationPermission | undefined;
    permissionChanges$: Subject<void>;
    requestPermission: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
  };
  let snackBar: { show: ReturnType<typeof vi.fn> };

  const element = () => fixture.nativeElement as HTMLElement;
  const toggle = () => element().querySelector<HTMLButtonElement>('button[role="switch"]')!;
  const isOn = () => toggle().getAttribute('aria-checked') === 'true';
  const setting = () => TestBed.inject(DailyScoreReminderSettingService).enabled();

  const create = async (permission: NotificationPermission | undefined) => {
    notifications.permission = permission;
    fixture = TestBed.createComponent(DailyScoreReminderToggle);
    await fixture.whenStable();
  };
  const tap = async () => {
    toggle().click();
    await fixture.whenStable();
  };
  const answerWith = (permission: NotificationPermission) => {
    notifications.requestPermission.mockImplementation(() => {
      notifications.permission = permission;
      return Promise.resolve(permission === 'granted');
    });
  };

  beforeEach(() => {
    notifications = {
      permission: 'default',
      permissionChanges$: new Subject<void>(),
      requestPermission: vi.fn<() => Promise<boolean>>(),
    };
    snackBar = { show: vi.fn() };
    TestBed.configureTestingModule({
      imports: [DailyScoreReminderToggle],
      providers: [
        { provide: BrowserNotificationService, useValue: notifications },
        { provide: SnackBarService, useValue: snackBar },
        { provide: DailyScoreReminderService, useValue: { time: '20:15' } },
      ],
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('should say when the reminder comes, and that the app has to be open', async () => {
    await create('default');

    expect(element().textContent).toContain('Comes at 20:15 while the app is open');
  });

  it('should be off, and ask for the permission only on a tap, before notifications are allowed', async () => {
    await create('default');
    expect(isOn()).toBe(false);
    expect(notifications.requestPermission).not.toHaveBeenCalled();
    answerWith('granted');

    await tap();

    expect(notifications.requestPermission).toHaveBeenCalledTimes(1);
    expect(isOn()).toBe(true);
  });

  it('should be on once notifications are allowed, wherever that was done', async () => {
    await create('granted');

    expect(isOn()).toBe(true);
  });

  it('should turn off and on again without losing the permission', async () => {
    await create('granted');
    answerWith('granted');

    await tap();
    expect(isOn()).toBe(false);
    expect(setting()).toBe(false);

    await tap();
    expect(isOn()).toBe(true);
    expect(setting()).toBe(true);
  });

  it('should stay off while the prompt waits for an answer', async () => {
    await create('default');
    notifications.requestPermission.mockReturnValue(new Promise<boolean>(() => undefined));

    await tap();

    expect(isOn()).toBe(false);
  });

  it('should follow a permission changed in the browser settings while the page is open', async () => {
    await create('denied');
    const changeTo = async (permission: NotificationPermission) => {
      notifications.permission = permission;
      notifications.permissionChanges$.next();
      await fixture.whenStable();
    };

    await changeTo('granted');
    expect(toggle().disabled).toBe(false);
    expect(isOn()).toBe(true);

    await changeTo('denied');
    expect(toggle().disabled).toBe(true);
    expect(isOn()).toBe(false);
  });

  it('should stay off when the prompt is closed without an answer', async () => {
    await create('default');
    answerWith('default');

    await tap();

    expect(isOn()).toBe(false);
    expect(toggle().disabled).toBe(false);
    expect(snackBar.show).toHaveBeenCalledWith('Reminder not turned on.');
  });

  it('should stay off and say where to allow notifications once they are refused', async () => {
    await create('default');
    answerWith('denied');

    await tap();

    expect(isOn()).toBe(false);
    expect(toggle().disabled).toBe(true);
    expect(element().textContent).toContain('You can allow them in your browser settings.');
  });

  it('should say so where the browser has no notifications', async () => {
    await create(undefined);

    expect(isOn()).toBe(false);
    expect(toggle().disabled).toBe(true);
    expect(element().textContent).toContain("This browser can't show notifications.");
  });
});
