import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatTabGroupHarness } from '@angular/material/tabs/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RewardsHub } from './rewards-hub';
import { RewardsService } from '../../services/rewards.service';
import { WithdrawalService } from '../../services/withdrawal.service';
import { CategoryService } from '../../services/category.service';
import { SpendingAnalyticsService } from '../../services/spending-analytics.service';
import { UserService } from '../../../../core/services/user.service';
import { QuickSpendDialog } from '../../components/quick-spend-dialog/quick-spend-dialog';

describe('RewardsHub', () => {
  let fixture: ComponentFixture<RewardsHub>;

  let mockDialog: {
    open: ReturnType<typeof vi.fn>;
  };

  let mockSnackBar: {
    open: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    mockDialog = {
      open: vi.fn().mockReturnValue({
        afterClosed: () => of({ title: 'Coffee', amount: 50 }),
      }),
    };

    mockSnackBar = {
      open: vi.fn(fakeSnackBarRef),
    };

    const mockRewardsService = {
      getRewards: vi.fn().mockReturnValue(of([])),
      getActiveRewards: vi.fn().mockReturnValue(of([])),
      getClaimedRewards: vi.fn().mockReturnValue(of([])),
    };

    const mockWithdrawalService = {
      getWithdrawals: vi.fn().mockReturnValue(of([])),
    };

    const mockCategoryService = {
      getCategories: vi.fn().mockReturnValue(of([])),
    };

    const mockSpendingAnalyticsService = {
      getAnalytics: vi.fn().mockReturnValue(
        of({
          period: 'thisMonth',
          granularity: 'daily',
          totalSpent: 0,
          withdrawalCount: 0,
          categoryBreakdown: [],
          spendingTrend: [],
        }),
      ),
    };

    const mockUserService = {
      user$: of({ id: 'user_default', balance: 500 }),
      getUser: vi.fn().mockReturnValue(of({ id: 'user_default', balance: 500 })),
    };

    await TestBed.configureTestingModule({
      imports: [RewardsHub],
      providers: [
        // A tab switch otherwise waits for a CSS transition, which jsdom never runs.
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        { provide: MatDialog, useValue: mockDialog },
        { provide: MatSnackBar, useValue: mockSnackBar },
        { provide: RewardsService, useValue: mockRewardsService },
        { provide: WithdrawalService, useValue: mockWithdrawalService },
        { provide: CategoryService, useValue: mockCategoryService },
        { provide: SpendingAnalyticsService, useValue: mockSpendingAnalyticsService },
        { provide: UserService, useValue: mockUserService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RewardsHub);
    fixture.detectChanges();
  });

  it('should have one heading, "Rewards", and open on the store', () => {
    const element = fixture.nativeElement as HTMLElement;

    expect(Array.from(element.querySelectorAll('h1'), (heading) => heading.textContent.trim())).toEqual(['Rewards']);
    expect(element.querySelector('app-reward-store')).not.toBeNull();
    expect(element.querySelector('app-withdrawal-ledger, app-spending-analytics')).toBeNull();
  });

  it('should name its tabs Store, History and Analytics', async () => {
    const group = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatTabGroupHarness);
    const labels = await Promise.all((await group.getTabs()).map((tab) => tab.getLabel()));

    expect(labels).toEqual([
      expect.stringContaining('Store'),
      expect.stringContaining('History'),
      expect.stringContaining('Analytics'),
    ]);
  });

  it.each([
    ['History', 'app-withdrawal-ledger'],
    ['Analytics', 'app-spending-analytics'],
  ])('should show %s on its own tab', async (label, content) => {
    const tabs = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatTabGroupHarness);

    await tabs.selectTab({ label: new RegExp(label) });

    expect((fixture.nativeElement as HTMLElement).querySelector(content)).not.toBeNull();
  });

  it('should open Quick Spend dialog and show snackbar when submitted via DOM button click', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const button = compiled.querySelector<HTMLButtonElement>('.quick-spend-action-button')!;
    button.click();

    expect(mockDialog.open).toHaveBeenCalledWith(QuickSpendDialog, {
      width: '400px',
    });
    expect(mockSnackBar.open).toHaveBeenCalledWith('Quick spend "Coffee" recorded', 'Close', { duration: 3000 });
  });

  it('should not display snackbar when Quick Spend dialog is dismissed without submission', () => {
    mockDialog.open.mockReturnValueOnce({
      afterClosed: () => of(undefined),
    });

    const compiled = fixture.nativeElement as HTMLElement;
    const button = compiled.querySelector<HTMLButtonElement>('.quick-spend-action-button')!;
    button.click();

    expect(mockDialog.open).toHaveBeenCalledWith(QuickSpendDialog, {
      width: '400px',
    });
    expect(mockSnackBar.open).not.toHaveBeenCalled();
  });
});
