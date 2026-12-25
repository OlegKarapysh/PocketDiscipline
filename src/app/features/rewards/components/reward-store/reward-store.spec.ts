import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Observable } from 'rxjs';
import { EMPTY, Subject, of, throwError } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { MatSelectHarness } from '@angular/material/select/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';
import { By } from '@angular/platform-browser';
import { RewardStore } from './reward-store';
import { RewardsService } from '../../services/rewards.service';
import { CategoryService } from '../../services/category.service';
import { UserService } from '../../../../core/services/user.service';
import type { User } from '../../../../core/models/user.model';
import type { RewardItem } from '../../../../core/models/reward.model';
import type { RewardCategory } from '../../../../core/models/reward-category.model';
import { RewardFormDialog } from '../reward-form-dialog/reward-form-dialog';
import { RewardCard } from '../reward-card/reward-card';
import { ConfirmService } from '../../../../shared/services/confirm.service';

describe('RewardStore', () => {
  let fixture: ComponentFixture<RewardStore>;

  let mockRewardsService: {
    getRewards: ReturnType<typeof vi.fn>;
    claimReward: ReturnType<typeof vi.fn>;
    deleteReward: ReturnType<typeof vi.fn>;
  };
  let mockCategoryService: { getCategories: ReturnType<typeof vi.fn> };
  let mockUserService: { user$: Observable<User | undefined> };
  let mockDialog: { open: ReturnType<typeof vi.fn> };
  let mockSnackBar: { open: ReturnType<typeof vi.fn> };
  let mockConfirm: { ask: ReturnType<typeof vi.fn> };

  let mockCategories: RewardCategory[];
  let mockRewards: RewardItem[];

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
      candidate.textContent.includes(label),
    )!;
  const click = async (label: string) => {
    button(label).click();
    await fixture.whenStable();
  };
  const titles = () => Array.from(element().querySelectorAll('.card-title'), (title) => title.textContent.trim());
  const emptyState = () => element().querySelector('.empty-state');
  const card = () => fixture.debugElement.query(By.directive(RewardCard));
  const search = async (text: string) => {
    const field = element().querySelector<HTMLInputElement>('.search-field input')!;
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const chooseCategory = async (name: RegExp) => {
    const select = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatSelectHarness);
    await select.clickOptions({ text: name });
  };
  const open = async () => {
    fixture = TestBed.createComponent(RewardStore);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    mockCategories = [
      {
        id: 'cat-general',
        name: 'General',
        color: '#6b7280',
        icon: 'category',
        isDefault: true,
        isProtected: true,
        createdAt: 0,
      },
      {
        id: 'cat-tech',
        name: 'Gear & Tech',
        color: '#3b82f6',
        icon: 'devices',
        isDefault: true,
        isProtected: false,
        createdAt: 0,
      },
    ];

    mockRewards = [
      {
        id: 'rew-1',
        title: 'Mechanical Keyboard',
        cost: 2500,
        categoryId: 'cat-tech',
        type: 'one-time',
        status: 'active',
        claimCount: 0,
        claimedAt: null,
        createdAt: 1000,
      },
      {
        id: 'rew-2',
        title: 'Wireless Mouse',
        cost: 800,
        categoryId: 'cat-tech',
        type: 'one-time',
        status: 'claimed',
        claimedAt: 2000,
        claimCount: 1,
        createdAt: 500,
      },
    ];

    mockRewardsService = {
      getRewards: vi.fn().mockReturnValue(of(mockRewards)),
      claimReward: vi.fn().mockResolvedValue({ id: 'w-1', amount: 2500, title: 'Claimed: Mechanical Keyboard' }),
      deleteReward: vi.fn().mockResolvedValue(undefined),
    };
    mockCategoryService = { getCategories: vi.fn().mockReturnValue(of(mockCategories)) };
    mockUserService = {
      user$: of({ id: 1, name: 'Current', balance: 3000, createdAt: 0, updatedAt: 0 }),
    };
    mockDialog = { open: vi.fn() };
    mockSnackBar = { open: vi.fn(fakeSnackBarRef) };
    mockConfirm = { ask: vi.fn().mockReturnValue(of(true)) };

    await TestBed.configureTestingModule({
      imports: [RewardStore],
      providers: [
        { provide: RewardsService, useValue: mockRewardsService },
        { provide: CategoryService, useValue: mockCategoryService },
        { provide: UserService, useValue: mockUserService },
        { provide: MatDialog, useValue: mockDialog },
        { provide: MatSnackBar, useValue: mockSnackBar },
        { provide: ConfirmService, useValue: mockConfirm },
      ],
    }).compileComponents();

    await open();
  });

  it('should show the active rewards, each with its own category, and count both kinds', () => {
    expect(titles()).toEqual(['Mechanical Keyboard']);
    expect(element().querySelector('.card-subtitle')?.textContent.trim()).toBe('Gear & Tech');
    expect(
      Array.from(element().querySelectorAll('.status-toggle button'), (toggle) => toggle.textContent.trim()),
    ).toEqual(['Active wishlist (1)', 'Claimed (1)']);
  });

  it('should show the claimed rewards on request', async () => {
    await click('Claimed (1)');

    expect(titles()).toEqual(['Wireless Mouse']);
  });

  it('should filter the rewards by category', async () => {
    await chooseCategory(/General/);
    expect(titles()).toEqual([]);

    await chooseCategory(/Gear & Tech/);
    expect(titles()).toEqual(['Mechanical Keyboard']);

    await chooseCategory(/All categories/);
    expect(titles()).toEqual(['Mechanical Keyboard']);
  });

  it.each([
    ['part of a title in any case', ' KEYB ', ['Mechanical Keyboard']],
    ['text in no title', 'mouse', []],
  ])('should show the rewards whose title matches the search: %s', async (_case, text, found) => {
    await search(text);

    expect(titles()).toEqual(found);
  });

  it('should open an empty reward form from the toolbar', async () => {
    await click('Add reward');

    expect(mockDialog.open).toHaveBeenCalledWith(RewardFormDialog, { width: '460px' });
  });

  it('offers the first reward without search controls on an empty wishlist', async () => {
    mockRewardsService.getRewards.mockReturnValue(of([]));
    await open();
    expect(element().querySelector('.search-field')).toBeNull();
    await click('Create first reward');
    expect(mockDialog.open).toHaveBeenCalledWith(RewardFormDialog, { width: '460px' });
    await click('Claimed (0)');
    expect(emptyState()?.textContent).toContain('No claimed milestones');
  });

  it('clears a failed search and category filter without changing the selected list', async () => {
    await click('Claimed (1)');
    await chooseCategory(/General/);
    await search('pizza');
    expect(emptyState()?.textContent).toContain('No matching rewards');
    await click('Clear filters');
    expect(titles()).toEqual(['Wireless Mouse']);
  });

  it('keeps affordability specific to the wishlist and follows the available balance', async () => {
    const user = new Subject<User>();
    mockUserService.user$ = user;
    await open();
    const setBalance = async (balance: number) => {
      user.next({ id: 1, name: 'Current', balance, createdAt: 0, updatedAt: 0 });
      await fixture.whenStable();
    };
    await setBalance(2500);
    element().querySelector<HTMLButtonElement>('button[role="switch"]')!.click();
    await fixture.whenStable();
    expect(titles()).toEqual(['Mechanical Keyboard']);
    await setBalance(799);
    expect(titles()).toEqual([]);
    expect(emptyState()?.textContent).toContain('No matching rewards');
    await click('Claimed (1)');
    expect(titles()).toEqual(['Wireless Mouse']);
    await click('Active wishlist');
    await click('Clear filters');
    expect(titles()).toEqual(['Mechanical Keyboard']);
  });

  it('should open the form on the reward being edited', () => {
    card().triggerEventHandler('edit', mockRewards[0]);

    expect(mockDialog.open).toHaveBeenCalledWith(RewardFormDialog, {
      width: '460px',
      data: { reward: mockRewards[0] },
    });
  });

  describe('claiming a reward', () => {
    it('should claim it and say what it cost', async () => {
      await click('Claim reward');

      expect(mockRewardsService.claimReward).toHaveBeenCalledWith(mockRewards[0]);
      expect(mockSnackBar.open).toHaveBeenCalledWith(
        `Redeemed "Mechanical Keyboard" for ${(2500).toLocaleString('uk-UA')} ₴`,
        'Close',
        expect.any(Object),
      );
    });

    it('should claim it once, however often the button is tapped, until the claim settles', async () => {
      let settle: (withdrawal: { amount: number }) => void = () => undefined;
      mockRewardsService.claimReward.mockReturnValueOnce(
        new Promise((resolve) => {
          settle = resolve;
        }),
      );

      button('Claim reward').click();
      button('Claim reward').click();
      await fixture.whenStable();
      expect(mockRewardsService.claimReward).toHaveBeenCalledTimes(1);
      expect(button('Claim reward').disabled).toBe(true);

      settle({ amount: 2500 });
      await vi.waitFor(() => {
        expect(button('Claim reward').disabled).toBe(false);
      });
    });

    it('should show why it failed, and let the user try again', async () => {
      mockRewardsService.claimReward.mockRejectedValueOnce(new Error('Not enough balance'));

      await click('Claim reward');

      expect(mockSnackBar.open).toHaveBeenCalledWith('Not enough balance', 'Close', expect.any(Object));
      expect(button('Claim reward').disabled).toBe(false);
    });
  });

  describe('deleting a reward', () => {
    it('should ask first, naming the reward, as a destructive action', async () => {
      mockConfirm.ask.mockReturnValue(EMPTY);

      card().triggerEventHandler('delete', mockRewards[0]);
      await fixture.whenStable();

      expect(mockConfirm.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('"Mechanical Keyboard"') as unknown,
          isDestructive: true,
        }),
      );
      expect(mockRewardsService.deleteReward).not.toHaveBeenCalled();
    });

    it('should delete it once confirmed', async () => {
      card().triggerEventHandler('delete', mockRewards[0]);

      await vi.waitFor(() => {
        expect(mockSnackBar.open).toHaveBeenCalledWith('Deleted "Mechanical Keyboard"', 'Close', expect.any(Object));
      });
      expect(mockRewardsService.deleteReward).toHaveBeenCalledWith('rew-1');
    });

    it('should show why it failed', async () => {
      mockRewardsService.deleteReward.mockRejectedValueOnce(new Error('Disk is full'));

      card().triggerEventHandler('delete', mockRewards[0]);

      await vi.waitFor(() => {
        expect(mockSnackBar.open).toHaveBeenCalledWith('Disk is full', 'Close', expect.any(Object));
      });
    });
  });

  it('should not claim there are no rewards before the first read of the rewards arrives', async () => {
    const rewards = new Subject<RewardItem[]>();
    mockRewardsService.getRewards.mockReturnValue(rewards);
    fixture = TestBed.createComponent(RewardStore);
    const toggleLabels = () =>
      fixture.debugElement
        .queryAll(By.css('.status-toggle button'))
        .map((toggle) => (toggle.nativeElement as HTMLElement).textContent.trim());

    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.debugElement.query(By.css('.empty-state'))).toBeNull();
    expect(toggleLabels()).toEqual(['Active wishlist', 'Claimed']);

    rewards.next([]);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.debugElement.query(By.css('.empty-state'))).not.toBeNull();
    expect(toggleLabels()).toEqual(['Active wishlist (0)', 'Claimed (0)']);
  });

  it('should show the cards only once their categories and the balance are read', async () => {
    const categories = new Subject<RewardCategory[]>();
    const user = new Subject<User>();
    mockCategoryService.getCategories.mockReturnValue(categories);
    mockUserService.user$ = user;
    fixture = TestBed.createComponent(RewardStore);
    const cards = () => fixture.debugElement.queryAll(By.directive(RewardCard));

    fixture.detectChanges();
    await fixture.whenStable();
    expect(cards()).toHaveLength(0);

    categories.next(mockCategories);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(cards()).toHaveLength(0);
    expect(fixture.debugElement.query(By.css('.empty-state'))).toBeNull();

    user.next({ id: 1, name: 'Current', balance: 3000, createdAt: 0, updatedAt: 0 });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(cards()).toHaveLength(1);
  });

  it.each([
    ['rewards', () => mockRewardsService.getRewards.mockReturnValue(throwError(() => new Error('Database error')))],
    [
      'categories',
      () => mockCategoryService.getCategories.mockReturnValue(throwError(() => new Error('Database error'))),
    ],
    ['balance', () => (mockUserService.user$ = throwError(() => new Error('Database error')))],
  ])('should report a failed %s query instead of breaking the view', async (_query, fail) => {
    fail();

    await open();

    expect(mockSnackBar.open).toHaveBeenCalledWith('Database error', 'Close', expect.any(Object));
    expect(titles()).toEqual([]);
    expect(emptyState()).toBeNull();
    expect(button('Add reward')).toBeDefined();
  });
});
