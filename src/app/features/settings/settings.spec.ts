import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { BehaviorSubject, EMPTY, NEVER, of } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { Settings } from './settings';
import { ConfirmService } from '../../shared/services/confirm.service';
import { SnackBarService } from '../../shared/services/snack-bar.service';
import { DailyScoreReminderService } from '../daily-scores/services/daily-score-reminder.service';
import { DatabasePurgeService } from './services/database-purge.service';
import { PomodoroRewardRateService } from '../pomodoro/services/pomodoro-reward-rate.service';
import { BrowserNotificationService } from '../../core/services/browser-notification.service';
import { UserService } from '../../core/services/user.service';
import type { User } from '../../core/models/user.model';
import { BalanceSetupDialog } from './components/balance-setup-dialog/balance-setup-dialog';

describe('Settings', () => {
  let fixture: ComponentFixture<Settings>;
  let askMock: ReturnType<typeof vi.fn>;
  let purgeMock: ReturnType<typeof vi.fn>;
  let snackBarMock: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let navigateSpy: ReturnType<typeof vi.spyOn>;
  let user$: BehaviorSubject<User>;
  let notificationsMock: { canAsk: boolean; requestPermission: ReturnType<typeof vi.fn<() => Promise<boolean>>> };
  let setUpBalanceMock: ReturnType<typeof vi.fn>;
  let openDialogMock: ReturnType<typeof vi.fn>;

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(element().querySelectorAll('button')).find((candidate) => candidate.textContent.includes(label));

  beforeEach(async () => {
    askMock = vi.fn();
    purgeMock = vi.fn().mockResolvedValue(undefined);
    snackBarMock = { show: vi.fn(), error: vi.fn() };
    user$ = new BehaviorSubject<User>({ id: 1, name: 'Current', balance: 1200, createdAt: 0, updatedAt: 0 });
    setUpBalanceMock = vi.fn().mockResolvedValue(undefined);
    openDialogMock = vi.fn();
    notificationsMock = { canAsk: true, requestPermission: vi.fn<() => Promise<boolean>>() };

    await TestBed.configureTestingModule({
      imports: [Settings],
      providers: [
        provideRouter([]),
        { provide: ConfirmService, useValue: { ask: askMock } },
        { provide: DatabasePurgeService, useValue: { purge: purgeMock } },
        { provide: SnackBarService, useValue: snackBarMock },
        { provide: PomodoroRewardRateService, useValue: { rates$: NEVER, saveRates: vi.fn() } },
        { provide: UserService, useValue: { user$, setUpBalance: setUpBalanceMock } },
        { provide: MatDialog, useValue: { open: openDialogMock } },
        { provide: BrowserNotificationService, useValue: notificationsMock },
        { provide: DailyScoreReminderService, useValue: { time: '20:15' } },
      ],
    }).compileComponents();

    navigateSpy = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(Settings);
    await fixture.whenStable();
  });

  it('should render a single page header titled Settings', () => {
    const headers = element().querySelectorAll('app-page-header');
    expect(headers).toHaveLength(1);
    expect(headers[0].textContent).toContain('Settings');
  });

  it.each([
    ['Import data', '/settings/data-import'],
    ['Manage reward categories', '/rewards/categories'],
    ['Import jar statement', '/settings/jar-import'],
    ['Import Telegram scores', '/settings/telegram-import'],
  ])('should link "%s" to %s', (text, href) => {
    const link = Array.from(element().querySelectorAll('a')).find((candidate) => candidate.textContent.includes(text));

    expect(link?.getAttribute('href')).toBe(href);
  });

  describe('daily score reminder', () => {
    const turnOnButton = () => button('Turn on daily score reminder');

    const answer = async (granted: boolean, canAskAgain = false) => {
      notificationsMock.requestPermission.mockImplementation(() => {
        notificationsMock.canAsk = canAskAgain;
        return Promise.resolve(granted);
      });
      turnOnButton()!.click();
      await fixture.whenStable();
    };

    it('should ask for the permission only on a tap, then drop the button', async () => {
      expect(notificationsMock.requestPermission).not.toHaveBeenCalled();

      await answer(true);

      expect(snackBarMock.show).toHaveBeenCalledWith('Reminder on. It comes at 20:15 while the app is open.');
      expect(turnOnButton()).toBeUndefined();
    });

    it('should say where to allow notifications once they are refused', async () => {
      await answer(false);

      expect(snackBarMock.show).toHaveBeenCalledWith(
        'Notifications are off. You can allow them in your browser settings.',
      );
      expect(turnOnButton()).toBeUndefined();
    });

    it('should keep the button when the prompt is closed without an answer', async () => {
      await answer(false, true);

      expect(snackBarMock.show).toHaveBeenCalledWith('Reminder not turned on.');
      expect(turnOnButton()).toBeDefined();
    });

    it('should not offer the reminder when the browser cannot ask', () => {
      notificationsMock.canAsk = false;

      const other = TestBed.createComponent(Settings);
      other.detectChanges();

      expect((other.nativeElement as HTMLElement).textContent).not.toContain('Turn on daily score reminder');
    });
  });

  describe('set up balance', () => {
    const setUpButton = () => button('Set up balance');

    const setUpWith = async (amount: number | undefined) => {
      openDialogMock.mockReturnValue({ afterClosed: () => of(amount) });
      setUpButton()!.click();
      await fixture.whenStable();
    };

    it('should offer the setup while the balance has not been set up', () => {
      expect(setUpButton()).toBeDefined();
    });

    it('should offer no setup, and say so, when the balance cannot be read', async () => {
      const failure = new Error('IndexedDB is gone');

      user$.error(failure);
      fixture = TestBed.createComponent(Settings);
      await fixture.whenStable();

      expect(snackBarMock.error).toHaveBeenCalledWith(failure, 'Failed to load balance');
      expect(setUpButton()).toBeUndefined();
    });

    it('should hide the setup once the balance has been set up', async () => {
      user$.next({ ...user$.value, balanceSetUpAt: 1000 });
      await fixture.whenStable();

      expect(setUpButton()).toBeUndefined();
    });

    it('should open the dialog with the current balance', async () => {
      askMock.mockReturnValue(NEVER);

      await setUpWith(5000);

      expect(openDialogMock).toHaveBeenCalledWith(BalanceSetupDialog, expect.objectContaining({ data: 1200 }));
    });

    it('should set up the entered balance once the user confirms', async () => {
      askMock.mockReturnValue(of(true));

      await setUpWith(5000);

      const question = askMock.mock.lastCall?.[0] as { message: string };
      expect(question.message).toMatch(/changes from 1\s200 ₴ to 5\s000 ₴/);
      expect(setUpBalanceMock).toHaveBeenCalledWith(5000);
      expect(snackBarMock.show).toHaveBeenCalledWith(expect.stringMatching(/^Balance set to 5\s000 ₴\.$/));
    });

    it('should accept a balance of 0', async () => {
      askMock.mockReturnValue(of(true));

      await setUpWith(0);

      expect(setUpBalanceMock).toHaveBeenCalledWith(0);
    });

    it('should not ask or save when the dialog is cancelled', async () => {
      await setUpWith(undefined);

      expect(askMock).not.toHaveBeenCalled();
      expect(setUpBalanceMock).not.toHaveBeenCalled();
    });

    it('should not save when the user does not confirm', async () => {
      askMock.mockReturnValue(EMPTY);

      await setUpWith(5000);

      expect(setUpBalanceMock).not.toHaveBeenCalled();
      expect(snackBarMock.show).not.toHaveBeenCalled();
    });

    it('should report a failed setup', async () => {
      const failure = new Error('boom');
      askMock.mockReturnValue(of(true));
      setUpBalanceMock.mockRejectedValue(failure);

      await setUpWith(5000);

      expect(snackBarMock.error).toHaveBeenCalledWith(failure, 'Failed to set up the balance.');
      expect(snackBarMock.show).not.toHaveBeenCalled();
    });
  });

  describe('purge database', () => {
    const clickPurge = async () => {
      button('Purge database')!.click();
      await fixture.whenStable();
    };

    it('should ask for confirmation before purging', async () => {
      askMock.mockReturnValue(NEVER);

      await clickPurge();

      expect(askMock).toHaveBeenCalledWith(expect.objectContaining({ isDestructive: true }));
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it('should not purge when the user cancels', async () => {
      askMock.mockReturnValue(EMPTY);

      await clickPurge();

      expect(purgeMock).not.toHaveBeenCalled();
      expect(snackBarMock.show).not.toHaveBeenCalled();
    });

    it('should purge, confirm with a snackbar and go home when the user agrees', async () => {
      askMock.mockReturnValue(of(true));

      await clickPurge();

      expect(purgeMock).toHaveBeenCalled();
      expect(snackBarMock.show).toHaveBeenCalledWith('Database purged.');
      expect(navigateSpy).toHaveBeenCalledWith(['/']);
    });

    it('should report a failed purge and stay on the page', async () => {
      const failure = new Error('boom');
      askMock.mockReturnValue(of(true));
      purgeMock.mockRejectedValue(failure);

      await clickPurge();

      expect(snackBarMock.error).toHaveBeenCalledWith(failure, 'Failed to purge database.');
      expect(snackBarMock.show).not.toHaveBeenCalled();
      expect(navigateSpy).not.toHaveBeenCalled();
    });
  });
});
