import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { BehaviorSubject, EMPTY, NEVER, Subject, of } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { Settings } from './settings';
import { ConfirmService } from '../../shared/services/confirm.service';
import { SnackBarService } from '../../shared/services/snack-bar.service';
import { DatabasePurgeService } from './services/database-purge.service';
import { PomodoroRewardsDialog } from '../pomodoro/components/pomodoro-rewards-dialog/pomodoro-rewards-dialog';
import type { PomodoroRewardRates } from '../pomodoro/models/pomodoro-reward-rates.type';
import { PomodoroRewardRateService } from '../pomodoro/services/pomodoro-reward-rate.service';
import { EngagementType } from '../../core/models/engagement-type.enum';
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
  let rates$: Subject<PomodoroRewardRates>;
  let setUpBalanceMock: ReturnType<typeof vi.fn>;
  let openDialogMock: ReturnType<typeof vi.fn>;
  let openDialogs: unknown[];
  let getRatesMock: ReturnType<typeof vi.fn<() => Promise<PomodoroRewardRates>>>;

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
    openDialogs = [];
    rates$ = new Subject<PomodoroRewardRates>();
    getRatesMock = vi.fn<() => Promise<PomodoroRewardRates>>();

    await TestBed.configureTestingModule({
      imports: [Settings],
      providers: [
        provideRouter([]),
        { provide: ConfirmService, useValue: { ask: askMock } },
        { provide: DatabasePurgeService, useValue: { purge: purgeMock } },
        { provide: SnackBarService, useValue: snackBarMock },
        { provide: PomodoroRewardRateService, useValue: { rates$, getRates: getRatesMock } },
        { provide: UserService, useValue: { user$, setUpBalance: setUpBalanceMock } },
        { provide: MatDialog, useValue: { open: openDialogMock, openDialogs } },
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
    ['Restore a backup', '/settings/data-import'],
    ['Reward categories', '/rewards/categories'],
    ['Jar statement', '/settings/jar-import'],
    ['Telegram scores', '/settings/telegram-import'],
  ])('should link "%s" to %s', (text, href) => {
    const link = Array.from(element().querySelectorAll('a')).find((candidate) => candidate.textContent.includes(text));

    expect(link?.getAttribute('href')).toBe(href);
  });

  it('should offer the daily score reminder', () => {
    expect(element().querySelector('app-daily-score-reminder-toggle')).not.toBeNull();
  });

  describe('pomodoro rewards', () => {
    const rates: PomodoroRewardRates = { [EngagementType.WORK]: 90, [EngagementType.STUDY]: 1500 };
    const row = () => button('Pomodoro rewards')!;

    it('should show no amounts until the rates are read, then the stored ones', async () => {
      expect(row().textContent).not.toContain('₴');

      rates$.next(rates);
      await fixture.whenStable();

      expect(row().textContent).toMatch(/Work\s+90\s*₴\s+·\s+Study\s+1\s500\s*₴/);
    });

    it('should open the dialog with the stored rates, also before the row shows them', async () => {
      getRatesMock.mockResolvedValue(rates);

      row().click();
      await fixture.whenStable();

      expect(openDialogMock).toHaveBeenCalledWith(PomodoroRewardsDialog, expect.objectContaining({ data: rates }));
      expect(snackBarMock.show).not.toHaveBeenCalled();
    });

    it('should open one dialog on a double tap', async () => {
      getRatesMock.mockResolvedValue(rates);
      openDialogMock.mockImplementation(() => openDialogs.push({}));

      row().click();
      row().click();
      await fixture.whenStable();

      expect(openDialogMock).toHaveBeenCalledTimes(1);
    });

    it('should say so, and open nothing to save over the real rates, when they cannot be read', async () => {
      getRatesMock.mockRejectedValue(new Error('IndexedDB is gone'));

      row().click();
      await fixture.whenStable();

      expect(openDialogMock).not.toHaveBeenCalled();
      expect(snackBarMock.show).toHaveBeenCalledWith('Could not load your pomodoro rewards.');
    });

    it('should stop showing rates it can no longer read', async () => {
      rates$.next(rates);
      await fixture.whenStable();

      rates$.error(new Error('IndexedDB is gone'));
      await fixture.whenStable();

      expect(row().textContent).not.toContain('₴');
      expect(snackBarMock.show).toHaveBeenCalledWith('Could not load your pomodoro rewards.');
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

  describe('delete all data', () => {
    const clickDelete = async () => {
      button('Delete all data')!.click();
      await fixture.whenStable();
    };

    it('should ask for confirmation before deleting', async () => {
      askMock.mockReturnValue(NEVER);

      await clickDelete();

      expect(askMock).toHaveBeenCalledWith(expect.objectContaining({ isDestructive: true }));
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it('should say that backups are kept', async () => {
      askMock.mockReturnValue(NEVER);

      await clickDelete();

      expect(askMock).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringMatching(/Backup files are kept.*Google Drive/) as string }),
      );
    });

    it('should not delete when the user cancels', async () => {
      askMock.mockReturnValue(EMPTY);

      await clickDelete();

      expect(purgeMock).not.toHaveBeenCalled();
      expect(snackBarMock.show).not.toHaveBeenCalled();
    });

    it('should delete, confirm with a snackbar and go home when the user agrees', async () => {
      askMock.mockReturnValue(of(true));

      await clickDelete();

      expect(purgeMock).toHaveBeenCalled();
      expect(snackBarMock.show).toHaveBeenCalledWith('All data deleted.');
      expect(navigateSpy).toHaveBeenCalledWith(['/']);
    });

    it('should report a failed deletion and stay on the page', async () => {
      const failure = new Error('boom');
      askMock.mockReturnValue(of(true));
      purgeMock.mockRejectedValue(failure);

      await clickDelete();

      expect(snackBarMock.error).toHaveBeenCalledWith(failure, 'Failed to delete the data.');
      expect(snackBarMock.show).not.toHaveBeenCalled();
      expect(navigateSpy).not.toHaveBeenCalled();
    });
  });
});
